import { Button } from '@pravah/ui-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { AnnouncementCard } from '@/features/customer/marketplace/AnnouncementCard';
import { useAnnouncement } from '@/features/customer/marketplace/use-marketplace';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';

/** One announcement from a followed business (opened from the feed or its push notification). */
export default function AnnouncementScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const { announcementId, organizationId } = useLocalSearchParams<{
    announcementId: string;
    organizationId?: string;
  }>();
  const announcement = useAnnouncement(organizationId ?? '', announcementId);
  const stateOf = useScreenStateOf();
  const data = announcement.query.data;

  return (
    <Screen
      title={t('customer.following.announcement')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(announcement.query, {
        available: announcement.available,
        unavailableDescription: t('customer.unavailable.feed'),
        skeleton: <DetailSkeleton />,
      })}
      testID="announcement-screen"
    >
      {data ? (
        <>
          <AnnouncementCard announcement={data} full />
          <Button
            variant="outline"
            label={t('customer.following.visit', { business: data.businessName })}
            onPress={() => {
              router.push({ pathname: '/business/[slug]', params: { slug: data.businessSlug } });
            }}
            fullWidth
          />
        </>
      ) : null}
    </Screen>
  );
}
