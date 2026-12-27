'use client';

import { useCallback, useTransition } from 'react';
import { type FieldValues, type Path, type UseFormReturn } from 'react-hook-form';
import { type ActionResult } from '@/lib/actions/action-result';
import { applyActionError } from '@/lib/actions/apply-action-error';

export type FormAction<TInput, TOutput = never> = (input: TInput) => Promise<ActionResult<TOutput>>;

/**
 * Runs a Server Action for a form inside a transition. `pending` drives the submit button; errors
 * land on the fields (or the form root). A redirecting action never resolves here: Next.js turns
 * its rejection into the navigation, so nothing after the call runs.
 */
export function useActionForm<TValues extends FieldValues, TTransformed>(
  form: UseFormReturn<TValues, unknown, TTransformed>,
  fields: readonly Path<TValues>[],
) {
  const [pending, startTransition] = useTransition();
  const submit = useCallback(
    <TOutput>(task: () => Promise<ActionResult<TOutput>>, onSuccess?: (data: TOutput) => void) => {
      form.clearErrors('root');
      startTransition(async () => {
        const result = await task();
        if (result.ok) onSuccess?.(result.data);
        else applyActionError(form.setError, result.error, { fields });
      });
    },
    [form, fields],
  );
  return { pending, submit };
}
