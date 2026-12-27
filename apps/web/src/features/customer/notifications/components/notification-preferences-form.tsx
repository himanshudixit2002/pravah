'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@pravah/ui-web/components/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormRootMessage,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { Switch } from '@pravah/ui-web/components/switch';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useForm, useWatch, type Path, type UseFormReturn } from 'react-hook-form';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { KEYED_ISSUES, useCustomerErrorTranslator } from '../../shared/form-errors';
import {
  CUSTOMER_CATEGORIES,
  preferenceUpdateFrom,
  type CustomerCategory,
  type PreferenceFormState,
} from '../model';
import {
  NotificationPreferencesFormSchema,
  type NotificationPreferencesFormValues,
} from '../schemas';
import { updateNotificationPreferences } from '../server/actions';

const CHANNELS = ['inApp', 'push', 'email'] as const;
type ChannelKey = (typeof CHANNELS)[number];

const isFormPath = (path: string): path is Path<NotificationPreferencesFormValues> =>
  /^(categories\.[a-z]+\.(inApp|push|email)|quietHours\.(enabled|start|end)|timezone)$/.test(path);

function CategoryRow({
  category,
  form,
}: {
  readonly category: CustomerCategory;
  readonly form: UseFormReturn<NotificationPreferencesFormValues>;
}) {
  const t = useTranslations('customer.notifications.preferences');
  const inApp = useWatch({ control: form.control, name: `categories.${category}.inApp` });
  const toggle = (channel: ChannelKey, checked: boolean) => {
    form.setValue(`categories.${category}.${channel}`, checked, { shouldDirty: true });
    // Push and email ride on the inbox: switching it off switches them off too.
    if (channel === 'inApp' && !checked) {
      form.setValue(`categories.${category}.push`, false, { shouldDirty: true });
      form.setValue(`categories.${category}.email`, false, { shouldDirty: true });
    }
  };
  return (
    <li className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_repeat(3,5.5rem)] sm:items-center">
      <div className="min-w-0">
        <p className="text-sm font-medium">{t(`categories.${category}.label`)}</p>
        <p className="text-xs text-muted-foreground">{t(`categories.${category}.hint`)}</p>
      </div>
      {CHANNELS.map((channel) => (
        <FormField
          key={channel}
          control={form.control}
          name={`categories.${category}.${channel}`}
          render={({ field }) => (
            <FormItem className="flex items-center justify-between gap-2 sm:justify-center">
              <span className="text-xs text-muted-foreground sm:hidden" aria-hidden="true">
                {t(`channels.${channel}`)}
              </span>
              <FormControl>
                <Switch
                  size="sm"
                  checked={field.value}
                  disabled={channel !== 'inApp' && !inApp}
                  onCheckedChange={(checked) => toggle(channel, checked)}
                  aria-label={t('channelFor', {
                    channel: t(`channels.${channel}`),
                    category: t(`categories.${category}.label`),
                  })}
                />
              </FormControl>
            </FormItem>
          )}
        />
      ))}
    </li>
  );
}

export interface NotificationPreferencesFormProps {
  readonly initial: PreferenceFormState;
}

/**
 * Per category: the inbox (master switch), push and email; then one quiet-hours window when pushes
 * wait (urgent security alerts still arrive). Saved for every customer category at once.
 */
export function NotificationPreferencesForm({ initial }: NotificationPreferencesFormProps) {
  const t = useTranslations('customer.notifications.preferences');
  const tActions = useTranslations('common.actions');
  const translate = useCustomerErrorTranslator();
  const form = useForm<NotificationPreferencesFormValues>({
    resolver: zodResolver(NotificationPreferencesFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues: initial,
  });
  const quietEnabled = useWatch({ control: form.control, name: 'quietHours.enabled' });

  const onSubmit = async (values: NotificationPreferencesFormValues) => {
    const result = await updateNotificationPreferences({
      preferences: preferenceUpdateFrom(values),
    });
    if (!result.ok) {
      applyActionError(form.setError, result.error, { fields: isFormPath });
      return;
    }
    form.reset(values);
    toast.success(t('saved'));
  };

  return (
    <Form form={form} onSubmit={onSubmit}>
      <FormRootMessage />
      <div className="overflow-hidden rounded-xl border border-border">
        <div
          aria-hidden="true"
          className="hidden bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground sm:grid sm:grid-cols-[minmax(0,1fr)_repeat(3,5.5rem)]"
        >
          <span>{t('category')}</span>
          {CHANNELS.map((channel) => (
            <span key={channel} className="text-center">
              {t(`channels.${channel}`)}
            </span>
          ))}
        </div>
        <ul className="divide-y divide-border">
          {CUSTOMER_CATEGORIES.map((category) => (
            <CategoryRow key={category} category={category} form={form} />
          ))}
        </ul>
      </div>
      <fieldset className="grid gap-4 rounded-xl border border-border p-4">
        <legend className="px-1 text-sm font-medium">{t('quietHours.title')}</legend>
        <FormField
          control={form.control}
          name="quietHours.enabled"
          render={({ field }) => (
            <FormItem>
              <Switch
                checked={field.value}
                onCheckedChange={field.onChange}
                label={t('quietHours.enable')}
                description={t('quietHours.hint', { zone: initial.timezone })}
              />
            </FormItem>
          )}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="quietHours.start"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('quietHours.from')}</FormLabel>
                <FormControl>
                  <Input type="time" step={60} disabled={!quietEnabled} {...field} />
                </FormControl>
                <FormMessage t={translate} />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="quietHours.end"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('quietHours.to')}</FormLabel>
                <FormControl>
                  <Input type="time" step={60} disabled={!quietEnabled} {...field} />
                </FormControl>
                <FormMessage t={translate} />
              </FormItem>
            )}
          />
        </div>
      </fieldset>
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
