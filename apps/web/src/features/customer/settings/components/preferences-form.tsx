'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { LOCALES, THEMES, type PreferencesDto } from '@pravah/identity-access';
import { Button } from '@pravah/ui-web/components/button';
import { Combobox } from '@pravah/ui-web/components/combobox';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormRootMessage,
} from '@pravah/ui-web/components/form';
import { RadioGroup, RadioGroupItem } from '@pravah/ui-web/components/radio-group';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Switch } from '@pravah/ui-web/components/switch';
import { useOptionalTheme } from '@pravah/ui-web/components/theme';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { KEYED_ISSUES, useCustomerErrorTranslator } from '../../shared/form-errors';
import { PreferencesFormSchema, type PreferencesFormValues } from '../schemas';
import { updateAccountPreferences } from '../server/actions';

const FIELDS = ['locale', 'timezone', 'theme', 'reducedMotion'] as const;

export interface PreferencesFormProps {
  readonly preferences: PreferencesDto;
  /** IANA zones offered, computed on the server so both renders agree. */
  readonly timeZones: readonly string[];
}

/** "Asia/Kolkata" → "Asia / Kolkata", searchable by city. */
function zoneLabel(zone: string): string {
  return zone.replaceAll('_', ' ').replaceAll('/', ' / ');
}

/**
 * Language, time zone, theme and reduced motion. A new language takes effect at once (the action
 * also switches this browser's UI language); the theme applies immediately on this device.
 */
export function PreferencesForm({ preferences, timeZones }: PreferencesFormProps) {
  const t = useTranslations('customer.settings.preferences');
  const tLocale = useTranslations('common.locale.names');
  const tTheme = useTranslations('common.theme');
  const tActions = useTranslations('common.actions');
  const translate = useCustomerErrorTranslator();
  const theme = useOptionalTheme();
  const form = useForm<PreferencesFormValues>({
    resolver: zodResolver(PreferencesFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues: { ...preferences },
  });
  const zoneOptions = useMemo(
    () => timeZones.map((zone) => ({ value: zone, label: zoneLabel(zone), keywords: [zone] })),
    [timeZones],
  );

  const onSubmit = async (values: PreferencesFormValues) => {
    const result = await updateAccountPreferences(values);
    if (!result.ok) {
      applyActionError(form.setError, result.error, { fields: [...FIELDS] });
      return;
    }
    theme?.setTheme(result.data.theme);
    form.reset({ ...result.data });
    toast.success(t('saved'));
  };

  return (
    <Form form={form} onSubmit={onSubmit} className="max-w-xl">
      <FormRootMessage />
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          control={form.control}
          name="locale"
          render={({ field, fieldState }) => (
            <FormItem>
              <FormLabel>{t('language')}</FormLabel>
              <FormControl>
                <SimpleSelect
                  value={field.value}
                  onValueChange={field.onChange}
                  invalid={fieldState.invalid}
                  options={LOCALES.map((locale) => ({ value: locale, label: tLocale(locale) }))}
                />
              </FormControl>
              <FormMessage t={translate} />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="timezone"
          render={({ field, fieldState }) => (
            <FormItem>
              <FormLabel>{t('timeZone')}</FormLabel>
              <FormControl>
                <Combobox
                  value={field.value}
                  onValueChange={(zone) => field.onChange(zone ?? '')}
                  options={zoneOptions}
                  invalid={fieldState.invalid}
                  labels={{
                    placeholder: t('timeZonePlaceholder'),
                    searchPlaceholder: t('timeZoneSearch'),
                    empty: t('timeZoneEmpty'),
                  }}
                />
              </FormControl>
              <FormMessage t={translate} />
            </FormItem>
          )}
        />
      </div>
      <FormField
        control={form.control}
        name="theme"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('theme')}</FormLabel>
            <FormControl>
              <RadioGroup
                value={field.value}
                onValueChange={field.onChange}
                className="grid gap-2 sm:grid-cols-3"
              >
                {THEMES.map((option) => (
                  <RadioGroupItem key={option} value={option} label={tTheme(option)} />
                ))}
              </RadioGroup>
            </FormControl>
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="reducedMotion"
        render={({ field }) => (
          <FormItem>
            <Switch
              checked={field.value}
              onCheckedChange={field.onChange}
              label={t('reducedMotion')}
              description={t('reducedMotionHint')}
            />
          </FormItem>
        )}
      />
      <div className="flex justify-end">
        <Button
          type="submit"
          loading={form.formState.isSubmitting}
          disabled={!form.formState.isDirty}
        >
          {tActions('save')}
        </Button>
      </div>
    </Form>
  );
}
