import { LOCALES, type Locale } from '@pravah/identity-access';
import {
  Button,
  Card,
  SectionHeader,
  SegmentedControl,
  Text,
  THEME_PREFERENCES,
  useTheme,
  type ThemePreference,
} from '@pravah/ui-native';
import * as Application from 'expo-application';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useLanguage } from '../hooks/useLanguage';
import { maskContact } from '../lib/mask';
import { useAuth } from '../providers/AuthProvider';
import { useMode } from '../providers/ModeProvider';
import { usePush } from '../providers/NotificationsProvider';
import { ModeSwitcher } from './ModeSwitcher';
import { NotificationPermissionPrompt } from './NotificationPermissionPrompt';

const THEME_LABEL_KEYS = {
  system: 'settings.themeSystem',
  light: 'settings.themeLight',
  dark: 'settings.themeDark',
} as const satisfies Record<ThemePreference, string>;

/**
 * Account and app settings shared by customer Profile and business More: who is signed in, the
 * mode switch, language, appearance, notifications and sign-out.
 */
export function SettingsPanel() {
  const { t } = useTranslation();
  const { session, signOut } = useAuth();
  const { mode, businessAvailable, switchMode } = useMode();
  const { locale, setLocale } = useLanguage();
  const { preference, setPreference } = useTheme();
  const push = usePush();
  const [signingOut, setSigningOut] = useState(false);
  const contact = session ? maskContact(session.user) : '';

  return (
    <View className="gap-6" testID="settings-panel">
      <Card variant="outline" padding="md">
        <View className="gap-1">
          <Text variant="label" tone="muted">
            {t('settings.account')}
          </Text>
          <Text variant="body">{t('settings.signedInAs', { contact })}</Text>
        </View>
      </Card>

      <View className="gap-2">
        <SectionHeader title={t('mode.label')} />
        <ModeSwitcher
          mode={mode}
          businessAvailable={businessAvailable}
          onChange={(next) => void switchMode(next)}
        />
      </View>

      <View className="gap-2">
        <SectionHeader title={t('settings.language')} />
        <SegmentedControl<Locale>
          accessibilityLabel={t('settings.language')}
          value={locale}
          onChange={(next) => void setLocale(next)}
          options={LOCALES.map((value) => ({ value, label: t(`languages.${value}`) }))}
        />
      </View>

      <View className="gap-2">
        <SectionHeader title={t('settings.theme')} />
        <SegmentedControl<ThemePreference>
          accessibilityLabel={t('settings.theme')}
          value={preference}
          onChange={setPreference}
          options={THEME_PREFERENCES.map((value) => ({ value, label: t(THEME_LABEL_KEYS[value]) }))}
        />
      </View>

      <View className="gap-2">
        <SectionHeader title={t('settings.notifications')} />
        {push.permission === 'granted' ? (
          <Text tone="muted">{t('settings.notificationsOn')}</Text>
        ) : push.permission === 'denied' ? (
          <Text tone="muted">{t('pushPrompt.denied')}</Text>
        ) : (
          <NotificationPermissionPrompt
            onEnable={push.requestPermission}
            onDismiss={push.dismissPrompt}
          />
        )}
      </View>

      <Button
        variant="outline"
        label={t('settings.signOut')}
        loading={signingOut}
        loadingLabel={t('settings.signingOut')}
        onPress={() => {
          setSigningOut(true);
          void signOut().finally(() => {
            setSigningOut(false);
          });
        }}
        fullWidth
        testID="sign-out"
      />
      <Text variant="caption" tone="muted" align="center">
        {t('settings.version', { version: Application.nativeApplicationVersion ?? 'dev' })}
      </Text>
    </View>
  );
}
