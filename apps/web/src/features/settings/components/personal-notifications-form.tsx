'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { PreferenceDto } from '@pravah/notifications';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { Switch } from '@pravah/ui-web/components/switch';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useForm, useWatch, type Control } from 'react-hook-form';
import { applyActionError } from '@/features/company/shared/action-error';
import { KEYED_ERRORS, useFormErrorTranslator } from '@/features/company/shared/form-errors';
import { SwitchField } from '@/features/company/shared/form-fields';
import type { ActionResult } from '@/lib/actions/action-result';
import {
  BUSINESS_CATEGORIES,
  PersonalNotificationsSchema,
  toPersonalValues,
  toPreferenceDtos,
  type BusinessCategory,
  type PersonalNotificationsValues,
} from '../personal-notifications';
import { SectionFormCard } from './section-form-card';

const CHANNELS = ['inApp', 'push', 'email'] as const;

export interface PersonalNotificationsFormProps {
  readonly preferences: readonly PreferenceDto[];
  /** Quiet hours are expressed in this zone (the organization's). */
  readonly timezone: string;
  readonly onSave: (
    preferences: PreferenceDto[],
  ) => Promise<ActionResult<{ readonly preferences: readonly PreferenceDto[] }>>;
}

function CategoryRow({
  control,
  category,
}: {
  readonly control: Control<PersonalNotificationsValues>;
  readonly category: BusinessCategory;
}) {
  const t = useTranslations('dashboard.company.settings.notifications.personal');
  const inbox = useWatch({ control, name: `categories.${category}.inApp` });
  const label = t(`categories.${category}`);
  return (
    <tr className="border-b border-border last:border-0">
      <th scope="row" className="py-3 pr-4 text-left text-sm font-medium">
        {label}
      </th>
      {CHANNELS.map((channel) => (
        <td key={channel} className="px-2 py-3 text-center">
          <FormField
            control={control}
            name={`categories.${category}.${channel}`}
            render={({ field }) => (
              <Switch
                size="sm"
                aria-label={t('cell', { category: label, channel: t(channel) })}
                checked={channel === 'inApp' ? field.value : inbox && field.value}
                disabled={channel !== 'inApp' && !inbox}
                onCheckedChange={(checked) => field.onChange(checked)}
              />
            )}
          />
        </td>
      ))}
    </tr>
  );
}

/** The member's own inbox, push and email choices per kind of update, plus quiet hours. */
export function PersonalNotificationsForm({
  preferences,
  timezone,
  onSave,
}: PersonalNotificationsFormProps) {
  const t = useTranslations('dashboard.company.settings.notifications.personal');
  const tCommon = useTranslations('dashboard.company.common');
  const te = useFormErrorTranslator();
  const form = useForm({
    resolver: zodResolver(PersonalNotificationsSchema, KEYED_ERRORS),
    defaultValues: toPersonalValues(preferences),
    mode: 'onTouched',
  });
  const quietEnabled = useWatch({ control: form.control, name: 'quietHours.enabled' });

  const submit = async (values: PersonalNotificationsValues) => {
    const result = await onSave(toPreferenceDtos(values, timezone));
    if (result.ok) {
      form.reset(toPersonalValues(result.data.preferences));
      toast.success(tCommon('saved'));
      return;
    }
    applyActionError(form.setError, result.error);
  };

  return (
    <Form form={form} onSubmit={submit}>
      <SectionFormCard
        title={t('title')}
        description={t('description')}
        footerHint={t('inboxRequired')}
      >
        <div className="-mx-2 overflow-x-auto px-2">
          <table className="w-full min-w-[22rem]">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th scope="col" className="pb-2 text-left font-medium">
                  {t('category')}
                </th>
                {CHANNELS.map((channel) => (
                  <th key={channel} scope="col" className="px-2 pb-2 font-medium">
                    {t(channel)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {BUSINESS_CATEGORIES.map((category) => (
                <CategoryRow key={category} control={form.control} category={category} />
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid gap-3 rounded-lg border border-border p-4">
          <SwitchField<PersonalNotificationsValues>
            control={form.control}
            name="quietHours.enabled"
            label={t('quietHours')}
            description={t('quietHoursHint', { timezone })}
          />
          {quietEnabled ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {(['start', 'end'] as const).map((key) => (
                <FormField
                  key={key}
                  control={form.control}
                  name={`quietHours.${key}`}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t(key === 'start' ? 'from' : 'to')}</FormLabel>
                      <FormControl>
                        <Input type="time" {...field} />
                      </FormControl>
                      <FormMessage t={te} />
                    </FormItem>
                  )}
                />
              ))}
            </div>
          ) : null}
        </div>
      </SectionFormCard>
    </Form>
  );
}
