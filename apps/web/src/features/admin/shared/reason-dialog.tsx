'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { REASON_MAX_LENGTH, REASON_MIN_LENGTH } from '@pravah/platform-admin';
import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Form, FormRootMessage } from '@pravah/ui-web/components/form';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { type ActionResult } from '@/lib/actions/action-result';
import { applyAdminActionError } from './apply-action-error';
import { TextareaField } from './fields';
import { KEYED_ERRORS } from './form-errors';
import { useResolveActionError } from './use-admin-action';

const ReasonFormSchema = z.object({
  reason: z.string().trim().min(REASON_MIN_LENGTH, 'REASON_TOO_SHORT').max(REASON_MAX_LENGTH),
});
type ReasonFormValues = z.input<typeof ReasonFormSchema>;

export interface ReasonDialogProps<T> {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: ReactNode;
  readonly description: ReactNode;
  readonly submitLabel: string;
  readonly destructive?: boolean;
  /** Runs the Server Action with the trimmed reason. */
  readonly onConfirm: (reason: string) => Promise<ActionResult<T>>;
  /** After success (the dialog closes itself). */
  readonly onDone: (data: T) => void;
}

/**
 * A decision that needs a written reason for the audit log (suspend, reactivate, unblock): the
 * reason is validated like the module validates it (3 to 500 characters) and server errors land
 * on the field or above the buttons.
 */
export function ReasonDialog<T>({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  destructive = false,
  onConfirm,
  onDone,
}: ReasonDialogProps<T>) {
  const t = useTranslations('admin.common');
  const tActions = useTranslations('common.actions');
  const resolve = useResolveActionError();
  const form = useForm<ReasonFormValues, unknown, z.output<typeof ReasonFormSchema>>({
    resolver: zodResolver(ReasonFormSchema, KEYED_ERRORS),
    defaultValues: { reason: '' },
    mode: 'onTouched',
  });

  const submit = async ({ reason }: z.output<typeof ReasonFormSchema>) => {
    const result = await onConfirm(reason);
    if (!result.ok) {
      applyAdminActionError(form.setError, resolve(result.error), { fields: ['reason'] });
      return;
    }
    form.reset({ reason: '' });
    onOpenChange(false);
    onDone(result.data);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) form.reset({ reason: '' });
        onOpenChange(next);
      }}
    >
      <DialogContent closeLabel={tActions('close')}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Form form={form} onSubmit={submit}>
          <TextareaField<ReasonFormValues>
            control={form.control}
            name="reason"
            label={t('reason')}
            description={t('reasonHint')}
            placeholder={t('reasonPlaceholder')}
            maxLength={REASON_MAX_LENGTH}
          />
          <FormRootMessage />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {tActions('cancel')}
            </Button>
            <Button
              type="submit"
              variant={destructive ? 'destructive' : 'default'}
              loading={form.formState.isSubmitting}
            >
              {submitLabel}
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
