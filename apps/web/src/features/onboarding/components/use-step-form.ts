'use client';

import { useCallback, useTransition } from 'react';
import { type FieldValues, type Path, type UseFormReturn } from 'react-hook-form';
import { type ActionResult } from '@/lib/actions/action-result';
import { applyActionError } from '@/lib/actions/apply-action-error';

/**
 * What a step does with its validated values: before the organization exists, keep them in the
 * wizard's draft (returns nothing); afterwards, call the step's Server Action (which moves on with
 * a redirect, or returns an error for the form).
 */
export type StepSave<TValues> = (values: TValues) => Promise<ActionResult<unknown>> | void;

export function useStepSubmit<TFieldValues extends FieldValues, TValues>(
  form: UseFormReturn<TFieldValues, unknown, TValues>,
  fields: readonly Path<TFieldValues>[],
  save: StepSave<TValues>,
) {
  const [pending, startTransition] = useTransition();
  const onSubmit = useCallback(
    (values: TValues) => {
      form.clearErrors('root');
      startTransition(async () => {
        const result = await save(values);
        if (result && !result.ok) applyActionError(form.setError, result.error, { fields });
      });
    },
    [form, fields, save],
  );
  return { pending, onSubmit };
}
