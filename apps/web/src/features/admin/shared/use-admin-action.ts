'use client';

import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useCallback, useTransition } from 'react';
import { type Messages } from '@/i18n/messages';
import { type ActionError, type ActionResult } from '@/lib/actions/action-result';
import { resolveActionErrorMessage, withResolvedMessages } from './action-errors';

type AdminErrorKey = keyof Messages['admin']['errors'];
type ShellErrorKey = keyof Messages['errors'];

/** Resolves a failed action's message (see `resolveActionErrorMessage`) and its field messages. */
export function useResolveActionError(): (error: ActionError) => ActionError {
  const tErrors = useTranslations('errors');
  const tAdmin = useTranslations('admin.errors');
  return useCallback(
    (error: ActionError) => {
      const message = resolveActionErrorMessage(
        error,
        { has: (code) => tErrors.has(code as ShellErrorKey) },
        {
          has: (code) => tAdmin.has(code as AdminErrorKey),
          translate: (code) => tAdmin(code as AdminErrorKey),
        },
      );
      return withResolvedMessages(error, message);
    },
    [tErrors, tAdmin],
  );
}

export interface RunHandlers<T> {
  /** Shown as a success toast (a function receives the result data). */
  readonly success?: string | ((data: T) => string);
  readonly onSuccess?: (data: T) => void;
  /** Replaces the default error toast (forms put the error on their fields instead). */
  readonly onError?: (error: ActionError) => void;
}

/**
 * Runs a Server Action from a button, menu or form inside a transition: `pending` drives busy
 * states; success and failure end in a toast with the translated message unless the caller
 * handles them. Resolves to whether the action succeeded.
 */
export function useAdminAction() {
  const [pending, startTransition] = useTransition();
  const resolve = useResolveActionError();
  const run = useCallback(
    <T>(task: () => Promise<ActionResult<T>>, handlers: RunHandlers<T> = {}): Promise<boolean> =>
      new Promise((done) => {
        startTransition(async () => {
          const result = await task();
          if (result.ok) {
            const success =
              typeof handlers.success === 'function'
                ? handlers.success(result.data)
                : handlers.success;
            if (success) toast.success(success);
            handlers.onSuccess?.(result.data);
            done(true);
            return;
          }
          const error = resolve(result.error);
          if (handlers.onError) handlers.onError(error);
          else toast.error(error.message);
          done(false);
        });
      }),
    [resolve],
  );
  return { pending, run };
}
