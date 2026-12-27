'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { DIGEST_FREQUENCIES, NotificationPrefsSchema, type NotificationPrefs } from '@pravah/organizations';
import { Form } from '@pravah/ui-web/components/form';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { applyActionError, stripPrefixes } from '@/features/company/shared/action-error';
import { KEYED_ERRORS } from '@/features/company/shared/form-errors';
import { SelectField, SwitchField } from '@/features/company/shared/form-fields';
import type { ActionResult } from '@/lib/actions/action-result';
import { SectionFormCard } from './section-form-card';

const CHANNELS = ['email', 'sms', 'push', 'whatsapp'] as const;

export interface BusinessNotificationsFormProps {
  readonly value: NotificationPrefs;
  readonly onSave: (
    value: NotificationPrefs,
  ) => Promise<ActionResult<{ readonly notificationPrefs: NotificationPrefs }>>;
}

/** What the business sends its team: channels, digests and the operational alerts. */
export function BusinessNotificationsForm({ value, onSave }: BusinessNotificationsFormProps) {
  const t = useTranslations('dashboard.company.settings.notifications.business');
  const tCommon = useTranslations('dashboard.company.common');
  const form = useForm({
    resolver: zodResolver(NotificationPrefsSchema, KEYED_ERRORS),
    defaultValues: value,
    mode: 'onTouched',
  });

  const submit = async (values: NotificationPrefs) => {
    const result = await onSave(values);
    if (result.ok) {
      form.reset(result.data.notificationPrefs);
      toast.success(tCommon('saved'));
      return;
    }
    applyActionError(form.setError, result.error, {
      mapPath: stripPrefixes('input.value.', 'notificationPrefs.'),
    });
  };

  return (
    <Form form={form} onSubmit={submit}>
      <SectionFormCard title={t('title')} description={t('description')}>
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-sm font-medium">{t('channels')}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {CHANNELS.map((channel) => (
              <SwitchField<NotificationPrefs>
                key={channel}
                control={form.control}
                name={`channels.${channel}`}
                label={t(`channel.${channel}`)}
              />
            ))}
          </div>
        </fieldset>
        <SelectField<NotificationPrefs>
          control={form.control}
          name="digest"
          label={t('digest')}
          options={DIGEST_FREQUENCIES.map((frequency) => ({
            value: frequency,
            label: t(`digestOptions.${frequency}`),
          }))}
          className="max-w-xs"
        />
        <div className="grid gap-3">
          <SwitchField<NotificationPrefs>
            control={form.control}
            name="lowStockAlerts"
            label={t('lowStockAlerts')}
          />
          <SwitchField<NotificationPrefs>
            control={form.control}
            name="dailySummary"
            label={t('dailySummary')}
          />
          <SwitchField<NotificationPrefs>
            control={form.control}
            name="newOrderAlerts"
            label={t('newOrderAlerts')}
          />
        </div>
      </SectionFormCard>
    </Form>
  );
}
