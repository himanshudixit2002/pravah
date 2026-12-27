'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { LocaleSettings } from '@pravah/organizations';
import { Combobox, type ComboboxOption } from '@pravah/ui-web/components/combobox';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@pravah/ui-web/components/form';
import { toast } from '@pravah/ui-web/components/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { applyActionError, stripPrefixes } from '@/features/company/shared/action-error';
import { KEYED_ERRORS, useFormErrorTranslator } from '@/features/company/shared/form-errors';
import { SelectField } from '@/features/company/shared/form-fields';
import { LOCALES } from '@/i18n/config';
import type { ActionResult } from '@/lib/actions/action-result';
import { DOCUMENT_DATE_FORMATS, formatDateExample } from '../date-format-example';
import { SectionFormCard } from './section-form-card';

const LocaleFormSchema = z.object({
  locale: z.enum(LOCALES),
  timezone: z.string().min(1).max(60),
  dateFormat: z.enum(DOCUMENT_DATE_FORMATS),
});
type LocaleFormValues = z.input<typeof LocaleFormSchema>;

export interface LocaleSettingsFormProps {
  readonly value: LocaleSettings;
  /** IANA zones the server knows (`Intl.supportedValuesOf('timeZone')`). */
  readonly timeZones: readonly string[];
  /** The request time, so examples render the same on server and client. */
  readonly now: string;
  readonly onSave: (value: LocaleSettings) => Promise<ActionResult<{ readonly locale: LocaleSettings }>>;
}

function toValues(value: LocaleSettings): LocaleFormValues {
  const locale = (LOCALES as readonly string[]).includes(value.locale) ? value.locale : 'en-IN';
  const dateFormat = (DOCUMENT_DATE_FORMATS as readonly string[]).includes(value.dateFormat)
    ? value.dateFormat
    : 'dd/MM/yyyy';
  return {
    locale: locale as LocaleFormValues['locale'],
    timezone: value.timezone,
    dateFormat: dateFormat as LocaleFormValues['dateFormat'],
  };
}

/** Document language, time zone and date format; the currency stays rupees (GST is INR-only). */
export function LocaleSettingsForm({ value, timeZones, now, onSave }: LocaleSettingsFormProps) {
  const t = useTranslations('dashboard.company.settings.locale');
  const tCommon = useTranslations('dashboard.company.common');
  const tNames = useTranslations('common.locale.names');
  const te = useFormErrorTranslator();
  const uiLocale = useLocale();
  const form = useForm({
    resolver: zodResolver(LocaleFormSchema, KEYED_ERRORS),
    defaultValues: toValues(value),
    mode: 'onTouched',
  });

  const zoneOptions: ComboboxOption[] = timeZones.map((zone) => ({
    value: zone,
    label: zone.replaceAll('_', ' '),
  }));
  const example = new Date(now);

  const submit = async (values: z.output<typeof LocaleFormSchema>) => {
    const result = await onSave({ ...values, currency: value.currency });
    if (result.ok) {
      form.reset(toValues(result.data.locale));
      toast.success(tCommon('saved'));
      return;
    }
    applyActionError(form.setError, result.error, {
      mapPath: stripPrefixes('input.value.', 'locale.'),
    });
  };

  return (
    <Form form={form} onSubmit={submit}>
      <SectionFormCard title={t('title')} description={t('description')}>
        <div className="grid gap-5 md:grid-cols-2">
          <div className="grid gap-2">
            <p className="text-sm font-medium">{t('currency')}</p>
            <p className="text-sm">{t('currencyValue', { code: value.currency })}</p>
            <p className="text-xs text-muted-foreground">{t('currencyHint')}</p>
          </div>
          <SelectField<LocaleFormValues>
            control={form.control}
            name="locale"
            label={t('language')}
            description={t('languageHint')}
            options={LOCALES.map((code) => ({ value: code, label: tNames(code) }))}
          />
          <FormField
            control={form.control}
            name="timezone"
            render={({ field, fieldState }) => (
              <FormItem>
                <FormLabel>{t('timezone')}</FormLabel>
                <FormControl>
                  <Combobox
                    options={zoneOptions}
                    value={field.value}
                    onValueChange={(zone) => field.onChange(zone ?? '')}
                    invalid={fieldState.invalid}
                    labels={{
                      placeholder: t('timezonePlaceholder'),
                      searchPlaceholder: t('timezoneSearch'),
                      empty: t('timezoneEmpty'),
                    }}
                  />
                </FormControl>
                <FormDescription>{t('timezoneHint')}</FormDescription>
                <FormMessage t={te} />
              </FormItem>
            )}
          />
          <SelectField<LocaleFormValues>
            control={form.control}
            name="dateFormat"
            label={t('dateFormat')}
            options={DOCUMENT_DATE_FORMATS.map((pattern) => ({
              value: pattern,
              label: formatDateExample(pattern, example, {
                timeZone: value.timezone,
                locale: uiLocale,
              }),
              description: pattern,
            }))}
          />
        </div>
      </SectionFormCard>
    </Form>
  );
}
