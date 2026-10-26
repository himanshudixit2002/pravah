import { SlideIn, Text, cn, tw } from '@pravah/ui-native';
import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export interface OfflineBannerProps {
  readonly online: boolean;
}

/**
 * Tells people the app is showing saved data. Announced politely to screen readers; renders
 * nothing while online so it never takes space.
 */
export function OfflineBanner({ online }: OfflineBannerProps) {
  const { t } = useTranslation();
  if (online) return null;
  return (
    <SlideIn direction="down">
      <View
        testID="offline-banner"
        accessible
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        className={cn('gap-0.5 px-4 py-2', tw.warning)}
      >
        <Text variant="label" className={tw.textOnWarning}>
          {t('offline.title')}
        </Text>
        <Text variant="caption" className={tw.textOnWarning}>
          {t('offline.description')}
        </Text>
      </View>
    </SlideIn>
  );
}

/**
 * Hosts the banner above every screen. While it shows, it owns the status-bar inset, so the
 * screens below receive a zero top inset instead of leaving a second gap.
 */
export function OfflineBannerHost({ children }: { readonly children: ReactNode }) {
  const online = useOnlineStatus();
  const insets = useSafeAreaInsets();
  const contentInsets = useMemo(() => (online ? insets : { ...insets, top: 0 }), [insets, online]);
  return (
    <View className="flex-1">
      {online ? null : (
        <View className={tw.warning} style={{ paddingTop: insets.top }}>
          <OfflineBanner online={false} />
        </View>
      )}
      <SafeAreaInsetsContext.Provider value={contentInsets}>
        {children}
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}
