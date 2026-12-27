'use client';

import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useCallback, useTransition } from 'react';
import { type Messages } from '@/i18n/messages';
import { type ActionError, type ActionResult } from '@/lib/actions/action-result';
import { resolveActionErrorMessage } from './action-errors';

type SalesErrorKey = keyof Messages['dashboard']['sales']['errors'];
type OrderErrorKey = keyof Messages['dashboard']['orders']['errors'];

/** The translated message for a failed Server Action (see `resolveActionErrorMessage`). */
export function useActionErrorMessage(): (error: ActionError) => string {
  const tErrors = useTranslations('errors');
  const tSales = useTranslations('dashboard.sales.errors');
  const tOrders = useTranslations('dashboard.orders.errors');
  return useCallback(
    (error: ActionError) =>
      resolveActionErrorMessage(
        error,
        { has: (code) => tErrors.has(code as keyof Messages['errors']) },
        [
          {
            has: (code) => tSales.has(code as SalesErrorKey),
            translate: (code) => tSales(code as SalesErrorKey),
          },
          {
            has: (code) => tOrders.has(code as OrderErrorKey),
            translate: (code) => tOrders(code as OrderErrorKey),
          },
        ],
      ),
    [tErrors, tSales, tOrders],
  );
}

export interface RunActionHandlers<T> {
  /** Shown as a success toast. */
  readonly success?: string | ((data: T) => string);
  readonly onSuccess?: (data: T) => void;
  /** Replaces the default error toast. */
  readonly onError?: (error: ActionError, message: string) => void;
}

/**
 * Runs a Server Action from a button or menu inside a transition: `pending` drives busy states
 * (buttons stay disabled while a request is in flight, so nothing is sent twice), success and
 * failure end in a toast with the translated message unless the caller handles them.
 */
export function useActionRunner() {
  const [pending, startTransition] = useTransition();
  const messageFor = useActionErrorMessage();
  const run = useCallback(
    <T>(task: () => Promise<ActionResult<T>>, handlers: RunActionHandlers<T> = {}) => {
      startTransition(async () => {
        const result = await task();
        if (result.ok) {
          const success =
            typeof handlers.success === 'function' ? handlers.success(result.data) : handlers.success;
          if (success) toast.success(success);
          handlers.onSuccess?.(result.data);
          return;
        }
        const message = messageFor(result.error);
        if (handlers.onError) handlers.onError(result.error, message);
        else toast.error(message);
      });
    },
    [messageFor],
  );
  return { pending, run, messageFor };
}
