'use client';

import { toast } from '@pravah/ui-web/components/toaster';
import { useCallback, useTransition } from 'react';
import type { ActionError, ActionResult } from '@/lib/actions/action-result';

export interface RunActionHandlers<T> {
  /** Shown as a success toast. */
  readonly success?: string;
  readonly onSuccess?: (data: T) => void;
  /** Replaces the default error toast (the translated `ActionError.message`). */
  readonly onError?: (error: ActionError) => void;
}

/**
 * Runs a Server Action from a button or menu item inside a transition: `pending` drives busy
 * states, success and failure end in a toast with the translated message unless the caller
 * handles them.
 */
export function useActionRunner() {
  const [pending, startTransition] = useTransition();
  const run = useCallback(
    <T>(task: () => Promise<ActionResult<T>>, handlers: RunActionHandlers<T> = {}) => {
      startTransition(async () => {
        const result = await task();
        if (result.ok) {
          if (handlers.success) toast.success(handlers.success);
          handlers.onSuccess?.(result.data);
          return;
        }
        if (handlers.onError) handlers.onError(result.error);
        else toast.error(result.error.message);
      });
    },
    [],
  );
  return { pending, run };
}
