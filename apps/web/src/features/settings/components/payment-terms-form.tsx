'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { PaymentTermsSettings } from '@pravah/organizations';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@pravah/ui-web/components/form';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { applyActionError, stripPrefixes } from '@/features/company/shared/action-error';
import { KEYED_ERRORS, useFormErrorTranslator } from '@/features/company/shared/form-errors';
import { TextareaField } from '@/features/company/shared/form-fields';
import type { ActionResult } from '@/lib/actions/action-result';
import { SectionFormCard } from './section-form-card';

/** Late fees are stored in basis points (1% = 100); the form edits percent with two decimals. */
const BASIS_POINTS_PER_PERCENT = 100;

const PaymentTermsFormSchema = z.object({
  defaultDueDays: z.number().int().min(0).max(365),
  lateFeePercent: z.number().min(0).max(100).nullable(),
  notes: z.string().trim().max(1000),
});
type PaymentTermsFormValues = z.infer<typeof PaymentTermsFormSchema>;

function toPaymentTerms(value: PaymentTermsFormValues): PaymentTermsSettings {
  return {
    defaultDueDays: value.defaultDueDays,
    lateFeeBasisPoints:
      value.lateFeePercent === null
        ? null
        : Math.round(value.lateFeePercent * BASIS_POINTS_PER_PERCENT),
    notes: value.notes === '' ? null : value.notes,
  };
}

function toValues(value: PaymentTermsSettings): PaymentTermsFormValues {
  return {
    defaultDueDays: value.defaultDueDays,
    lateFeePercent:
      value.lateFeeBasisPoints === null ? null : value.lateFeeBasisPoints / BASIS_POINTS_PER_PERCENT,
    notes: value.notes ?? '',
  };
}

const FIELD_FOR_PATH: Readonly<Record<string, string>> = {
  lateFeeBasisPoints: 'lateFeePercent',
};

export interface PaymentTermsFormProps {
  readonly value: PaymentTermsSettings;
  readonly onSave: (
    value: PaymentTermsSettings,
  ) => Promise<ActionResult<{ readonly paymentTerms: PaymentTermsSettings }>>;
}

/** Default due days, late fee and payment notes for new invoices. */
export function PaymentTermsForm({ value, onSave }: PaymentTermsFormProps) {
  const t = useTranslations('dashboard.company.settings.terms');
  const tCommon = useTranslations('dashboard.company.common');
  const te = useFormErrorTranslator();
  const form = useForm({
    resolver: zodResolver(PaymentTermsFormSchema, KEYED_ERRORS),
    defaultValues: toValues(value),
    mode: 'onTouched',
  });

  const submit = async (values: PaymentTermsFormValues) => {
    const result = await onSave(toPaymentTerms(values));
    if (result.ok) {
      form.reset(toValues(result.data.paymentTerms));
      toast.success(tCommon('saved'));
      return;
    }
    const strip = stripPrefixes('input.value.', 'paymentTerms.');
    applyActionError(form.setError, result.error, {
      mapPath: (path) => {
        const field = strip(path);
        return field === null ? null : (FIELD_FOR_PATH[field] ?? field);
      },
    });
  };

  return (
    <Form form={form} onSubmit={submit}>
      <SectionFormCard title={t('title')} description={t('description')}>
        <div className="grid gap-5 md:grid-cols-2">
          <FormField
            control={form.control}
            name="defaultDueDays"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('dueDays')}</FormLabel>
                <FormControl>
                  <NumberInput
                    value={field.value}
                    onValueChange={(next) => field.onChange(next)}
                    onBlur={field.onBlur}
                    min={0}
                    max={365}
                    unit={t('dueDaysSuffix')}
                    precision={0}
                  />
                </FormControl>
                <FormDescription>{t('dueDaysHint')}</FormDescription>
                <FormMessage t={te} />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="lateFeePercent"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('lateFee')}</FormLabel>
                <FormControl>
                  <NumberInput
                    value={field.value}
                    onValueChange={(next) => field.onChange(next)}
                    onBlur={field.onBlur}
                    min={0}
                    max={100}
                    precision={2}
                    step={0.5}
                    unit="%"
                  />
                </FormControl>
                <FormDescription>{t('lateFeeHint')}</FormDescription>
                <FormMessage t={te} />
              </FormItem>
            )}
          />
        </div>
        <TextareaField<PaymentTermsFormValues>
          control={form.control}
          name="notes"
          label={t('notes')}
          description={t('notesHint')}
          maxLength={1000}
        />
      </SectionFormCard>
    </Form>
  );
}
