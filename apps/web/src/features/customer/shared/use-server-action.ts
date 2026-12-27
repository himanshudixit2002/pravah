'use client';

import { toast } from '@pravah/ui-web/components/toaster';
import { useCallback, useTransition } from 'react';
import { type ActionResult } from '@/lib/actions/action-result';

/**
 * Awaits a Server Action and reports a failure (already translated) as a toast. Confirmation
 * dialogs use it directly: they stay open until it settles and close from `onSuccess`.
 */
export async function settleAction<T>(
  call: () => Promise<ActionResult<T>>,
  onSuccess?: (data: T) => void,
): Promise<boolean> {
  const result = await call();
  if (result.ok) {
    onSuccess?.(result.data);
    return true;
  }
  toast.error(result.error.message);
  return false;
}

/**
 * Runs a Server Action from a button (no form): a pending flag for the button, the translated error
 * as a toast, and a callback with the data on success. The action itself refreshes the page.
 */
export function useServerAction() {
  const [pending, startTransition] = useTransition();
  const run = useCallback(
    <T>(call: () => Promise<ActionResult<T>>, onSuccess?: (data: T) => void) => {
      startTransition(async () => {
        await settleAction(call, onSuccess);
      });
    },
    [],
  );
  return { pending, run };
}
