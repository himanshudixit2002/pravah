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
import { type SelectOption } from '@pravah/ui-web/components/select';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { overrideBusinessPlan } from '../server/actions/businesses';
import { applyAdminActionError } from '../shared/apply-action-error';
import { SelectField, TextareaField } from '../shared/fields';
import { KEYED_ERRORS } from '../shared/form-errors';
import { useResolveActionError } from '../shared/use-admin-action';

const KEEP_CYCLE = 'keep';

const OverrideFormSchema = z.object({
  planCode: z.string().min(1),
  billingCycle: z.enum(['month', 'year']).nullable(),
  reason: z.string().trim().min(REASON_MIN_LENGTH, 'REASON_TOO_SHORT').max(REASON_MAX_LENGTH),
});
type OverrideFormValues = z.input<typeof OverrideFormSchema>;
type OverrideFormOutput = z.output<typeof OverrideFormSchema>;

export interface OverridePlanDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly organizationId: string;
  readonly businessName: string;
  readonly currentPlanCode: string;
  readonly currentCycle: 'month' | 'year' | null;
  readonly planOptions: readonly SelectOption[];
}

/**
 * Puts a business on another plan now (platform-admin's `OverridePlan` through billing-plans: a
 * fresh period, no charge) with a reason for the audit log.
 */
export function OverridePlanDialog({
  open,
  onOpenChange,
  organizationId,
  businessName,
  currentPlanCode,
  currentCycle,
  planOptions,
}: OverridePlanDialogProps) {
  const t = useTranslations('admin.businesses.override');
  const tDrawer = useTranslations('admin.businesses.drawer');
  const tCommon = useTranslations('admin.common');
  const tActions = useTranslations('common.actions');
  const resolve = useResolveActionError();
  const defaults: OverrideFormValues = { planCode: currentPlanCode, billingCycle: null, reason: '' };
  const form = useForm<OverrideFormValues, unknown, OverrideFormOutput>({
    resolver: zodResolver(OverrideFormSchema, KEYED_ERRORS),
    defaultValues: defaults,
    mode: 'onTouched',
  });

  const submit = async (values: OverrideFormOutput) => {
    const result = await overrideBusinessPlan({ organizationId, ...values });
    if (!result.ok) {
      applyAdminActionError(form.setError, resolve(result.error), {
        fields: ['planCode', 'billingCycle', 'reason'],
      });
      return;
    }
    const plan = planOptions.find((option) => option.value === result.data.planCode);
    toast.success(t('done', { business: businessName, plan: plan?.label ?? result.data.planCode }));
    form.reset(defaults);
    onOpenChange(false);
  };

  const cycleOptions: SelectOption[] = [
    {
      value: KEEP_CYCLE,
      label: t('keepCycle'),
      ...(currentCycle ? { description: tDrawer(`cycle.${currentCycle}`) } : {}),
    },
    { value: 'month', label: tDrawer('cycle.month') },
    { value: 'year', label: tDrawer('cycle.year') },
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) form.reset(defaults);
        onOpenChange(next);
      }}
    >
      <DialogContent closeLabel={tActions('close')}>
        <DialogHeader>
          <DialogTitle>{t('title', { business: businessName })}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <Form form={form} onSubmit={submit}>
          <SelectField<OverrideFormValues>
            control={form.control}
            name="planCode"
            label={t('plan')}
            placeholder={t('planPlaceholder')}
            options={planOptions}
          />
          <SelectField<OverrideFormValues>
            control={form.control}
            name="billingCycle"
            label={t('cycle')}
            options={cycleOptions}
            nullValue={KEEP_CYCLE}
          />
          <TextareaField<OverrideFormValues>
            control={form.control}
            name="reason"
            label={tCommon('reason')}
            description={tCommon('reasonHint')}
            placeholder={tCommon('reasonPlaceholder')}
            maxLength={REASON_MAX_LENGTH}
          />
          <FormRootMessage />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {tActions('cancel')}
            </Button>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {t('submit')}
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
