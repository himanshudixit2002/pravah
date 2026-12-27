import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PushPermissionCard } from '@/components/NotificationPermissionPrompt';
import { Screen } from '@/components/Screen';
import { useProfile } from '@/features/customer/account/use-account';
import { customerKeys } from '@/features/customer/data/query-keys';
import { MarketplaceHome } from '@/features/customer/home/MarketplaceHome';
import { isUuid } from '@pravah/kernel';

/**
 * Customer Home: the marketplace with personal sections. Rewards show up here, so it is also the
 * first place the notification prompt appears.
 */
export default function CustomerHomeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const profile = useProfile();
  const [refreshing, setRefreshing] = useState(false);
  const { organizationId, announcementId } = useLocalSearchParams<{
    organizationId?: string;
    announcementId?: string;
  }>();

  // An announcement push lands here with both ids (the shell's routeForTarget); open it once.
  useEffect(() => {
    if (!isUuid(organizationId) || !isUuid(announcementId)) return;
    router.setParams({ organizationId: undefined, announcementId: undefined });
    router.push({
      pathname: '/home/announcements/[announcementId]',
      params: { announcementId, organizationId },
    });
  }, [announcementId, organizationId, router]);

  const name = profile.data?.displayName.trim() ?? '';
  return (
    <Screen
      title={name === '' ? t('public.home.title') : t('public.home.greeting', { name: name.split(' ')[0] ?? name })}
      subtitle={t('public.home.subtitle')}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void queryClient
          .invalidateQueries({ queryKey: customerKeys.marketplace.all })
          .finally(() => {
            setRefreshing(false);
          });
      }}
      testID="customer-home-screen"
    >
      <PushPermissionCard />
      <MarketplaceHome />
    </Screen>
  );
}
