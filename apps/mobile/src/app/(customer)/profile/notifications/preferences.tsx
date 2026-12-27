import { type PreferenceDto } from '@pravah/notifications';
import { Button, Card, Input, SectionHeader, Switch, Text } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useErrorMessage } from '@/hooks/useErrorMessage';
import { deviceTimezone } from '@/lib/device';
import {
  applyQuietHours,
  CUSTOMER_CATEGORIES,
  isLocked,
  isTimeOfDay,
  quietHoursOf,
  setChannel,
  type CustomerCategory,
  type PreferenceChannel,
} from '@/features/customer/notifications/preferences';
import {
  usePreferences,
  useUpdatePreferences,
} from '@/features/customer/notifications/use-notifications';
import { InlineError } from '@/features/customer/shared/components/InlineError';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';

const CATEGORY_KEYS = {
  orders: 'customer.notifications.categories.orders',
  claims: 'customer.notifications.categories.claims',
  vouchers: 'customer.notifications.categories.vouchers',
  draws: 'customer.notifications.categories.draws',
  invoices: 'customer.notifications.categories.invoices',
  announcements: 'customer.notifications.categories.announcements',
  security: 'customer.notifications.categories.security',
} as const satisfies Record<CustomerCategory, string>;

const CATEGORY_HELP_KEYS = {
  orders: 'customer.notifications.categoryHelp.orders',
  claims: 'customer.notifications.categoryHelp.claims',
  vouchers: 'customer.notifications.categoryHelp.vouchers',
  draws: 'customer.notifications.categoryHelp.draws',
  invoices: 'customer.notifications.categoryHelp.invoices',
  announcements: 'customer.notifications.categoryHelp.announcements',
  security: 'customer.notifications.categoryHelp.security',
} as const satisfies Record<CustomerCategory, string>;

const CHANNELS = [
  { channel: 'push', key: 'customer.notifications.channels.push' },
  { channel: 'inApp', key: 'customer.notifications.channels.inApp' },
  { channel: 'email', key: 'customer.notifications.channels.email' },
] as const satisfies readonly { readonly channel: PreferenceChannel; readonly key: string }[];

const DEFAULT_QUIET = { start: '22:00', end: '07:00' };

/** Channels per category and one quiet-hours window, saved to notifications' preferences. */
export default function NotificationPreferencesScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const describe = useErrorMessage();
  const preferences = usePreferences();
  const update = useUpdatePreferences();
  const stateOf = useScreenStateOf();
  const [draft, setDraft] = useState<PreferenceDto[] | null>(null);
  const current = draft ?? preferences.data?.preferences ?? [];
  const quiet = quietHoursOf(current);
  const [quietStart, setQuietStart] = useState<string | null>(null);
  const [quietEnd, setQuietEnd] = useState<string | null>(null);
  const start = quietStart ?? quiet?.start ?? DEFAULT_QUIET.start;
  const end = quietEnd ?? quiet?.end ?? DEFAULT_QUIET.end;
  const timesValid = isTimeOfDay(start) && isTimeOfDay(end);

  const edit = (next: PreferenceDto[]) => {
    setDraft(next);
  };

  const save = () => {
    const withQuiet =
      quiet === null ? current : applyQuietHours(current, { start, end }, deviceTimezone());
    update.mutate(withQuiet, {
      onSuccess: () => {
        setDraft(null);
        setQuietStart(null);
        setQuietEnd(null);
      },
    });
  };

  return (
    <Screen
      title={t('customer.notifications.preferences')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(preferences, {})}
      testID="notification-preferences-screen"
    >
      {CUSTOMER_CATEGORIES.map((category) => {
        const preference = current.find((item) => item.category === category);
        if (preference === undefined) return null;
        return (
          <Card key={category} variant="outline" padding="md">
            <View className="gap-2">
              <Text variant="h4">{t(CATEGORY_KEYS[category])}</Text>
              <Text variant="bodySm" tone="muted">
                {t(CATEGORY_HELP_KEYS[category])}
              </Text>
              {CHANNELS.map(({ channel, key }) => (
                <Switch
                  key={channel}
                  label={t(key)}
                  value={preference[channel]}
                  disabled={isLocked(category, channel)}
                  onValueChange={(value) => {
                    edit(setChannel(current, category, channel, value));
                  }}
                />
              ))}
            </View>
          </Card>
        );
      })}

      <View className="gap-2">
        <SectionHeader title={t('customer.notifications.quietHours')} />
        <Switch
          label={t('customer.notifications.quietHoursToggle')}
          description={t('customer.notifications.quietHoursHelp')}
          value={quiet !== null}
          onValueChange={(on) => {
            edit(applyQuietHours(current, on ? { start, end } : null, deviceTimezone()));
          }}
        />
        {quiet !== null ? (
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Input
                label={t('customer.notifications.from')}
                value={start}
                onChangeText={setQuietStart}
                placeholder="22:00"
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                errorText={isTimeOfDay(start) ? undefined : t('customer.notifications.timeInvalid')}
              />
            </View>
            <View className="flex-1">
              <Input
                label={t('customer.notifications.to')}
                value={end}
                onChangeText={setQuietEnd}
                placeholder="07:00"
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                errorText={isTimeOfDay(end) ? undefined : t('customer.notifications.timeInvalid')}
              />
            </View>
          </View>
        ) : null}
      </View>

      <InlineError error={update.error === null ? null : describe(update.error)} />
      <Button
        label={t('customer.notifications.save')}
        loading={update.isPending}
        disabled={!timesValid || (draft === null && quietStart === null && quietEnd === null)}
        onPress={save}
        fullWidth
        size="lg"
        testID="notification-preferences-save"
      />
    </Screen>
  );
}
