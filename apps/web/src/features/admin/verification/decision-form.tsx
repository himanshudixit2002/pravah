'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { REASON_MAX_LENGTH, REASON_MIN_LENGTH } from '@pravah/platform-admin';
import { Button } from '@pravah/ui-web/components/button';
import { Form, FormRootMessage, useWatch } from '@pravah/ui-web/components/form';
import { toast } from '@pravah/ui-web/components/toaster';
import { BadgeCheck, CircleX } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { decideVerification } from '../server/actions/verification';
import { applyAdminActionError } from '../shared/apply-action-error';
import { ChoiceField, TextareaField } from '../shared/fields';
import { KEYED_ERRORS } from '../shared/form-errors';
import { adminPaths } from '../shared/paths';
import { useResolveActionError } from '../shared/use-admin-action';

const DecisionFormSchema = z
  .object({
    decision: z.enum(['approved', 'rejected']),
    reason: z.string().trim().max(REASON_MAX_LENGTH),
  })
  .superRefine((value, issues) => {
    if (value.decision === 'rejected' && value.reason.length < REASON_MIN_LENGTH) {
      issues.addIssue({ code: 'custom', path: ['reason'], message: 'REASON_TOO_SHORT' });
    }
  });
type DecisionFormValues = z.input<typeof DecisionFormSchema>;
type DecisionFormOutput = z.output<typeof DecisionFormSchema>;

/**
 * Approve (an optional note) or reject (a reason the business sees) one verification request.
 * After the decision the reviewer goes back to the queue for the next one.
 */
export function VerificationDecisionForm({
  requestId,
  businessName,
}: {
  readonly requestId: string;
  readonly businessName: string;
}) {
  const t = useTranslations('admin.verification.decision');
  const tCommon = useTranslations('admin.common');
  const router = useRouter();
  const resolve = useResolveActionError();
  const form = useForm<DecisionFormValues, unknown, DecisionFormOutput>({
    resolver: zodResolver(DecisionFormSchema, KEYED_ERRORS),
    defaultValues: { decision: 'approved', reason: '' },
    mode: 'onTouched',
  });
  const decision = useWatch({ control: form.control, name: 'decision' });

  const submit = async (values: DecisionFormOutput) => {
    const result = await decideVerification({
      requestId,
      decision: values.decision,
      reason: values.reason.length > 0 ? values.reason : null,
    });
    if (!result.ok) {
      applyAdminActionError(form.setError, resolve(result.error), { fields: ['reason'] });
      return;
    }
    toast.success(
      values.decision === 'approved'
        ? t('approved', { business: businessName })
        : t('rejected', { business: businessName }),
    );
    router.push(adminPaths.verification());
  };

  return (
    <Form form={form} onSubmit={submit}>
      <ChoiceField<DecisionFormValues>
        control={form.control}
        name="decision"
        label={t('label')}
        choices={[
          {
            value: 'approved',
            title: t('approve'),
            description: t('approveHint'),
            icon: <BadgeCheck aria-hidden="true" />,
          },
          {
            value: 'rejected',
            title: t('reject'),
            description: t('rejectHint'),
            icon: <CircleX aria-hidden="true" />,
          },
        ]}
      />
      <TextareaField<DecisionFormValues>
        control={form.control}
        name="reason"
        label={decision === 'rejected' ? tCommon('reason') : tCommon('noteOptional')}
        description={decision === 'rejected' ? tCommon('reasonHint') : undefined}
        placeholder={decision === 'rejected' ? tCommon('reasonPlaceholder') : undefined}
        maxLength={REASON_MAX_LENGTH}
      />
      <FormRootMessage />
      <div className="flex justify-end">
        <Button
          type="submit"
          variant={decision === 'rejected' ? 'destructive' : 'default'}
          loading={form.formState.isSubmitting}
        >
          {decision === 'rejected' ? t('submitReject') : t('submitApprove')}
        </Button>
      </div>
    </Form>
  );
}
