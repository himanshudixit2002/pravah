'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { FiscalSettings } from '@pravah/organizations';
import { Form } from '@pravah/ui-web/components/form';
import { toast } from '@pravah/ui-web/components/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { applyActionError, stripPrefixes } from '@/features/company/shared/action-error';
import { KEYED_ERRORS } from '@/features/company/shared/form-errors';
import { SelectField } from '@/features/company/shared/form-fields';
import type { ActionResult } from '@/lib/actions/action-result';
import { SectionFormCard } from './section-form-card';

const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);

const FiscalFormSchema = z.object({
  startMonth: z.enum(MONTHS.map(String) as [string, ...string[]]),
});
type FiscalFormValues = z.infer<typeof FiscalFormSchema>;

export interface FiscalYearFormProps {
  readonly value: FiscalSettings;
  readonly fiscalYear: string;
  readonly onSave: (value: FiscalSettings) => Promise<ActionResult<{ readonly fiscal: FiscalSettings }>>;
}

/** The month the financial year starts in (April by default in India). */
export function FiscalYearForm({ value, fiscalYear, onSave }: FiscalYearFormProps) {
  const t = useTranslations('dashboard.company.settings.fiscal');
  const tCommon = useTranslations('dashboard.company.common');
  const locale = useLocale();
  const form = useForm({
    resolver: zodResolver(FiscalFormSchema, KEYED_ERRORS),
    defaultValues: { startMonth: String(value.startMonth) },
    mode: 'onTouched',
  });

  const monthOptions = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' });
    return MONTHS.map((month) => ({
      value: String(month),
      label: format.format(new Date(Date.UTC(2026, month - 1, 1))),
    }));
  }, [locale]);

  const submit = async (values: FiscalFormValues) => {
    const result = await onSave({ startMonth: Number(values.startMonth) });
    if (result.ok) {
      form.reset({ startMonth: String(result.data.fiscal.startMonth) });
      toast.success(tCommon('saved'));
      return;
    }
    applyActionError(form.setError, result.error, {
      mapPath: stripPrefixes('input.value.', 'fiscal.'),
    });
  };

  return (
    <Form form={form} onSubmit={submit}>
      <SectionFormCard
        title={t('title')}
        description={t('description')}
        footerHint={t('current', { label: fiscalYear })}
      >
        <SelectField<FiscalFormValues>
          control={form.control}
          name="startMonth"
          label={t('startMonth')}
          description={t('warning')}
          options={monthOptions}
          className="max-w-xs"
        />
      </SectionFormCard>
    </Form>
  );
}
