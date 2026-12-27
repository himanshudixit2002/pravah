'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { DOCUMENT_SERIES_KEYS, type DocumentSeriesSettings } from '@pravah/organizations';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { Switch } from '@pravah/ui-web/components/switch';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { useForm, useWatch, type Control } from 'react-hook-form';
import { applyActionError, stripPrefixes } from '@/features/company/shared/action-error';
import { KEYED_ERRORS, useFormErrorTranslator } from '@/features/company/shared/form-errors';
import type { ActionResult } from '@/lib/actions/action-result';
import { DocumentSeriesFormSchema, type DocumentSeriesFormValues } from '../schemas';
import { previewDocumentNumber } from '../series-preview';
import { SectionFormCard } from './section-form-card';

type SeriesKey = (typeof DOCUMENT_SERIES_KEYS)[number];

export interface DocumentSeriesFormProps {
  readonly value: DocumentSeriesSettings;
  /** The current fiscal year label ("2026-27"), computed on the server in the org's time zone. */
  readonly fiscalYear: string;
  readonly onSave: (
    value: DocumentSeriesSettings,
  ) => Promise<ActionResult<{ readonly documentSeries: DocumentSeriesSettings }>>;
}

function toValues(value: DocumentSeriesSettings): DocumentSeriesFormValues {
  return Object.fromEntries(
    DOCUMENT_SERIES_KEYS.map((key) => [key, { ...value[key] }]),
  ) as DocumentSeriesFormValues;
}

function SeriesPreview({
  control,
  seriesKey,
  fiscalYear,
}: {
  readonly control: Control<DocumentSeriesFormValues>;
  readonly seriesKey: SeriesKey;
  readonly fiscalYear: string;
}) {
  const t = useTranslations('dashboard.company.settings.series');
  const row = useWatch({ control, name: seriesKey });
  return (
    <p className="font-mono text-sm tabular-nums" aria-live="polite">
      <span className="sr-only">{t('previewLabel')} </span>
      {previewDocumentNumber(row, fiscalYear)}
    </p>
  );
}

function SeriesRow({
  control,
  seriesKey,
  fiscalYear,
}: {
  readonly control: Control<DocumentSeriesFormValues>;
  readonly seriesKey: SeriesKey;
  readonly fiscalYear: string;
}) {
  const t = useTranslations('dashboard.company.settings.series');
  const te = useFormErrorTranslator();
  const labelId = useId();
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className="grid gap-3 rounded-lg border border-border p-4 lg:grid-cols-[minmax(10rem,1.2fr)_8rem_7rem_minmax(9rem,1fr)_minmax(9rem,1fr)] lg:items-start lg:rounded-none lg:border-0 lg:border-b lg:px-0 lg:py-3"
    >
      <p id={labelId} className="font-medium lg:pt-2">
        {t(`keys.${seriesKey}`)}
      </p>
      <FormField
        control={control}
        name={`${seriesKey}.prefix`}
        render={({ field }) => (
          <FormItem>
            <FormLabel className="lg:sr-only">{t('prefix')}</FormLabel>
            <FormControl>
              <Input
                {...field}
                autoComplete="off"
                spellCheck={false}
                maxLength={10}
                className="uppercase"
              />
            </FormControl>
            <FormMessage t={te} />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name={`${seriesKey}.padding`}
        render={({ field }) => (
          <FormItem>
            <FormLabel className="lg:sr-only">{t('padding')}</FormLabel>
            <FormControl>
              <NumberInput
                value={field.value}
                onValueChange={(next) => field.onChange(next)}
                onBlur={field.onBlur}
                min={1}
                max={8}
                precision={0}
              />
            </FormControl>
            <FormMessage t={te} />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name={`${seriesKey}.resetYearly`}
        render={({ field }) => (
          <FormItem className="lg:pt-2">
            <Switch
              label={<span className="lg:sr-only">{t('resetYearly')}</span>}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked)}
            />
          </FormItem>
        )}
      />
      <div className="lg:pt-2">
        <span className="text-xs text-muted-foreground lg:sr-only">{t('preview')}</span>
        <SeriesPreview control={control} seriesKey={seriesKey} fiscalYear={fiscalYear} />
      </div>
    </div>
  );
}

/**
 * Prefix, number of digits and yearly restart for every document series, with a live preview of
 * the next number ("INV/2026-27/0001") in the organization's current fiscal year.
 */
export function DocumentSeriesForm({ value, fiscalYear, onSave }: DocumentSeriesFormProps) {
  const t = useTranslations('dashboard.company.settings.series');
  const tCommon = useTranslations('dashboard.company.common');
  const form = useForm({
    resolver: zodResolver(DocumentSeriesFormSchema, KEYED_ERRORS),
    defaultValues: toValues(value),
    mode: 'onTouched',
  });

  const submit = async (values: DocumentSeriesSettings) => {
    const result = await onSave(values);
    if (result.ok) {
      form.reset(toValues(result.data.documentSeries));
      toast.success(tCommon('saved'));
      return;
    }
    applyActionError(form.setError, result.error, {
      mapPath: stripPrefixes('input.value.', 'documentSeries.'),
    });
  };

  return (
    <Form form={form} onSubmit={submit}>
      <SectionFormCard
        title={t('title')}
        description={t('description')}
        footerHint={t('footer', { year: fiscalYear })}
      >
        <div
          aria-hidden="true"
          className="hidden border-b border-border pb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase lg:grid lg:grid-cols-[minmax(10rem,1.2fr)_8rem_7rem_minmax(9rem,1fr)_minmax(9rem,1fr)]"
        >
          <span>{t('document')}</span>
          <span>{t('prefix')}</span>
          <span>{t('padding')}</span>
          <span>{t('resetYearly')}</span>
          <span>{t('preview')}</span>
        </div>
        <div className="grid gap-3 lg:gap-0">
          {DOCUMENT_SERIES_KEYS.map((key) => (
            <SeriesRow key={key} control={form.control} seriesKey={key} fiscalYear={fiscalYear} />
          ))}
        </div>
      </SectionFormCard>
    </Form>
  );
}
