import { Button } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { AnnouncementCard } from '@/features/customer/marketplace/AnnouncementCard';
import { BusinessCardView } from '@/features/customer/marketplace/BusinessCardView';
import { useFollowing, useFollowingFeed } from '@/features/customer/marketplace/use-marketplace';
import { InlineState } from '@/features/customer/shared/components/InlineState';
import { HorizontalRail, Section } from '@/features/customer/shared/components/Section';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';

const CARD_WIDTH = 240;

/** Followed businesses and the feed of their announcements. */
export default function FollowingScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const following = useFollowing();
  const feed = useFollowingFeed();
  const stateOf = useScreenStateOf();
  const posts = feed.query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <Screen
      title={t('customer.following.title')}
      onBack={back}
      edges={['top', 'bottom']}
      refreshing={following.query.isRefetching || feed.query.isRefetching}
      onRefresh={
        following.available
          ? () => {
              void following.query.refetch();
              void feed.query.refetch();
            }
          : undefined
      }
      testID="following-screen"
    >
      <InlineState
        state={stateOf(following.query, {
          available: following.available,
          unavailableDescription: t('customer.unavailable.following'),
          isEmpty: (items) => items.length === 0,
          empty: {
            title: t('customer.following.emptyTitle'),
            description: t('customer.following.emptyDescription'),
            action: {
              label: t('customer.following.discover'),
              onPress: () => {
                router.push('/search');
              },
            },
          },
        })}
      >
        <HorizontalRail accessibilityLabel={t('customer.following.title')}>
          {(following.query.data ?? []).map((business) => (
            <BusinessCardView
              key={business.organizationId}
              business={business}
              width={CARD_WIDTH}
              onPress={() => {
                router.push({ pathname: '/business/[slug]', params: { slug: business.slug } });
              }}
            />
          ))}
        </HorizontalRail>
      </InlineState>
      {following.available && (following.query.data?.length ?? 0) > 0 ? (
        <Section title={t('customer.following.feed')}>
          <InlineState
            state={stateOf(feed.query, {
              isEmpty: (data) => data.pages.every((page) => page.items.length === 0),
              empty: { title: t('customer.following.feedEmpty') },
            })}
          >
            <View className="gap-3">
              {posts.map((announcement) => (
                <AnnouncementCard
                  key={announcement.id}
                  announcement={announcement}
                  onPress={() => {
                    router.push({
                      pathname: '/home/announcements/[announcementId]',
                      params: {
                        announcementId: announcement.id,
                        organizationId: announcement.organizationId,
                      },
                    });
                  }}
                />
              ))}
              {feed.query.hasNextPage ? (
                <Button
                  variant="ghost"
                  label={t('customer.following.more')}
                  loading={feed.query.isFetchingNextPage}
                  onPress={() => void feed.query.fetchNextPage()}
                  fullWidth
                />
              ) : null}
            </View>
          </InlineState>
        </Section>
      ) : null}
    </Screen>
  );
}
