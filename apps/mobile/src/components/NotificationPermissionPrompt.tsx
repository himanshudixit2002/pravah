import { Button, Card, Text } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { usePush } from '../providers/NotificationsProvider';

export interface NotificationPermissionPromptProps {
  readonly onEnable: () => Promise<unknown>;
  readonly onDismiss: () => Promise<unknown>;
}

/**
 * The explanation shown before the system permission dialog, which Android and iOS show only a
 * limited number of times: it says what the person gets, and "Not now" keeps the dialog unused.
 */
export function NotificationPermissionPrompt({
  onEnable,
  onDismiss,
}: NotificationPermissionPromptProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <Card variant="outline" padding="md" testID="push-permission-prompt">
      <View className="gap-3">
        <View className="gap-1">
          <Text variant="h4">{t('pushPrompt.title')}</Text>
          <Text variant="bodySm" tone="muted">
            {t('pushPrompt.description')}
          </Text>
        </View>
        <View className="flex-row gap-2">
          <Button
            label={t('pushPrompt.enable')}
            loading={busy}
            onPress={() => {
              setBusy(true);
              void onEnable().finally(() => {
                setBusy(false);
              });
            }}
          />
          <Button variant="ghost" label={t('common.notNow')} onPress={() => void onDismiss()} />
        </View>
      </View>
    </Card>
  );
}

/** Renders the prompt only at the right moment (signed in, never asked, not dismissed lately). */
export function PushPermissionCard() {
  const push = usePush();
  if (!push.promptVisible) return null;
  return (
    <NotificationPermissionPrompt
      onEnable={push.requestPermission}
      onDismiss={push.dismissPrompt}
    />
  );
}
