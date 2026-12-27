'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { REASON_MAX_LENGTH } from '@pravah/platform-admin';
import { Button } from '@pravah/ui-web/components/button';
import { Form, FormRootMessage, useWatch } from '@pravah/ui-web/components/form';
import { toast } from '@pravah/ui-web/components/toaster';
import { CircleCheck, EyeOff, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { type z } from 'zod';
import {
  ModerationDecisionFormSchema,
  moderationDecisionInput,
  noteRequired,
  type ModerationDecisionFormValues,
} from '../model/moderation';
import { decideModeration } from '../server/actions/moderation';
import { applyAdminActionError } from '../shared/apply-action-error';
import { ChoiceField, TextareaField } from '../shared/fields';
import { KEYED_ERRORS } from '../shared/form-errors';
import { useResolveActionError } from '../shared/use-admin-action';

type DecisionOutput = z.output<typeof ModerationDecisionFormSchema>;

const SUBMIT_LABELS = {
  hide: 'submitHide',
  remove: 'submitRemove',
  dismiss: 'submitDismiss',
} as const;

/**
 * Decides one report, and with it every open report about the same content: hide or remove the
 * content (with a note the business sees) or dismiss the report.
 */
export function ModerationDecisionForm({
  caseId,
  onDecided,
}: {
  readonly caseId: string;
  /** After a successful decision (the drawer closes). */
  readonly onDecided?: () => void;
}) {
  const t = useTranslations('admin.moderation.decision');
  const tCommon = useTranslations('admin.common');
  const resolve = useResolveActionError();
  const form = useForm<ModerationDecisionFormValues, unknown, DecisionOutput>({
    resolver: zodResolver(ModerationDecisionFormSchema, KEYED_ERRORS),
    defaultValues: { choice: 'hide', note: '' },
    mode: 'onTouched',
  });
  const choice = useWatch({ control: form.control, name: 'choice' });
  const required = noteRequired(choice);

  const submit = async (values: DecisionOutput) => {
    const result = await decideModeration(moderationDecisionInput(caseId, values.choice, values.note));
    if (!result.ok) {
      applyAdminActionError(form.setError, resolve(result.error), { fields: ['note'] });
      return;
    }
    toast.success(t('done', { count: result.data.closedReports }));
    onDecided?.();
  };

  return (
    <Form form={form} onSubmit={submit}>
      <ChoiceField<ModerationDecisionFormValues>
        control={form.control}
        name="choice"
        label={t('label')}
        choices={[
          {
            value: 'hide',
            title: t('hide'),
            description: t('hideHint'),
            icon: <EyeOff aria-hidden="true" />,
          },
          {
            value: 'remove',
            title: t('remove'),
            description: t('removeHint'),
            icon: <Trash2 aria-hidden="true" />,
          },
          {
            value: 'dismiss',
            title: t('dismiss'),
            description: t('dismissHint'),
            icon: <CircleCheck aria-hidden="true" />,
          },
        ]}
      />
      <TextareaField<ModerationDecisionFormValues>
        control={form.control}
        name="note"
        label={required ? t('note') : tCommon('noteOptional')}
        description={required ? t('noteHint') : undefined}
        maxLength={REASON_MAX_LENGTH}
      />
      <FormRootMessage />
      <div className="flex justify-end">
        <Button
          type="submit"
          variant={choice === 'remove' ? 'destructive' : 'default'}
          loading={form.formState.isSubmitting}
        >
          {t(SUBMIT_LABELS[choice])}
        </Button>
      </div>
    </Form>
  );
}
