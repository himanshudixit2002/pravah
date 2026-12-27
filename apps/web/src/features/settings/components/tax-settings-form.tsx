'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { TaxSettings } from '@pravah/organizations';
import { Form } from '@pravah/ui-web/components/form';
import type { SelectOption } from '@pravah/ui-web/components/select';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { applyActionError, stripPrefixes } from '@/features/company/shared/action-error';
import { KEYED_ERRORS } from '@/features/company/shared/form-errors';
import { SelectField, SwitchField, TextField } from '@/features/company/shared/form-fields';
import type { ActionResult } from '@/lib/actions/action-result';
import { TaxFormSchema, toTaxFormValues, toTaxSettings, type TaxFormValues } from '../schemas';
import { SectionFormCard } from './section-form-card';

export interface TaxSettingsFormProps {
  readonly value: TaxSettings;
  /** GST state codes with their translated names. */
  readonly stateOptions: readonly SelectOption[];
  readonly onSave: (value: TaxSettings) => Promise<ActionResult<{ readonly tax: TaxSettings }>>;
}

const FIELDS = ['gstin', 'pan', 'stateCode', 'compositionScheme', 'roundingMode'];

/** GSTIN, PAN, registration state, composition scheme and GST rounding. */
export function TaxSettingsForm({ value, stateOptions, onSave }: TaxSettingsFormProps) {
  const t = useTranslations('dashboard.company.settings.tax');
  const tCommon = useTranslations('dashboard.company.common');
  const form = useForm({
    resolver: zodResolver(TaxFormSchema, KEYED_ERRORS),
    defaultValues: toTaxFormValues(value),
    mode: 'onTouched',
  });

  const submit = async (values: TaxFormValues) => {
    const result = await onSave(toTaxSettings(values));
    if (result.ok) {
      form.reset(toTaxFormValues(result.data.tax));
      toast.success(tCommon('saved'));
      return;
    }
    applyActionError(form.setError, result.error, {
      mapPath: stripPrefixes('input.value.', 'tax.'),
      fields: FIELDS,
    });
  };

  const roundingOptions: SelectOption[] = [
    { value: 'invoice', label: t('rounding.invoice'), description: t('rounding.invoiceHint') },
    { value: 'line', label: t('rounding.line'), description: t('rounding.lineHint') },
  ];

  return (
    <Form form={form} onSubmit={submit}>
      <SectionFormCard title={t('title')} description={t('description')}>
        <div className="grid gap-5 md:grid-cols-2">
          <TextField<TaxFormValues>
            control={form.control}
            name="gstin"
            label={t('gstin')}
            description={t('gstinHint')}
            autoComplete="off"
            spellCheck={false}
            maxLength={15}
            className="md:col-span-2"
          />
          <TextField<TaxFormValues>
            control={form.control}
            name="pan"
            label={t('pan')}
            autoComplete="off"
            spellCheck={false}
            maxLength={10}
          />
          <SelectField<TaxFormValues>
            control={form.control}
            name="stateCode"
            label={t('state')}
            placeholder={t('statePlaceholder')}
            options={stateOptions}
          />
          <SelectField<TaxFormValues>
            control={form.control}
            name="roundingMode"
            label={t('roundingLabel')}
            options={roundingOptions}
          />
        </div>
        <SwitchField<TaxFormValues>
          control={form.control}
          name="compositionScheme"
          label={t('composition')}
          description={t('compositionHint')}
        />
      </SectionFormCard>
    </Form>
  );
}
