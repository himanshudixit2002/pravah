import { Badge, Button, Card, Text } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { type AnnouncementStatus } from '../data/gateways/announcements';
import { formatDateTime, useLocale } from '../data/format';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { useAnnouncements } from './use-announcements';

const STATUS_TONES = {
  draft: 'neutral',
  scheduled: 'info',
  published: 'success',
} as const satisfies Record<AnnouncementStatus, string>;

/** Updates and offers sent to followers or a customer segment, newest first, and a new one. */
export function AnnouncementsScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const locale = useLocale();
  const { announcements } = useBusinessServices();
  const { timezone, can } = useBusinessSession();
  const list = useAnnouncements();
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const canPublish = can('announcement.publish');

  const state =
    announcements === null
      ? ({ status: 'ready' } as const)
      : list.isPending
        ? ({ status: 'loading' } as const)
        : list.isError
          ? ({ status: 'error', error: list.error, onRetry: () => void list.refetch() } as const)
          : ({ status: 'ready' } as const);

  return (
    <Screen
      title={t('business.announcements.title')}
      onBack={back}
      edges={['top', 'bottom']}
      state={state}
      testID="announcements-screen"
    >
      {announcements === null ? (
        <UnavailableNotice description={t('business.unavailable.announcements')} />
      ) : null}
      {canPublish ? (
        <Button
          label={t('business.announcements.new')}
          fullWidth
          disabled={announcements === null}
          onPress={() => {
            router.push('/manage/announcements/new');
          }}
          testID="announcements-new"
        />
      ) : (
        <Text variant="bodySm" tone="muted">
          {t('business.announcements.notAllowed')}
        </Text>
      )}
      {announcements !== null && list.isSuccess && items.length === 0 ? (
        <Text tone="muted">{t('business.announcements.empty')}</Text>
      ) : null}
      {items.map((item) => (
        <Card key={item.id} variant="outline" padding="md">
          <View className="gap-2">
            <View className="flex-row items-start justify-between gap-2">
              <Text variant="h4" className="flex-1">
                {item.title}
              </Text>
              <Badge
                label={t(`business.announcements.status.${item.status}`)}
                tone={STATUS_TONES[item.status]}
                size="sm"
              />
            </View>
            <Text variant="bodySm" numberOfLines={3}>
              {item.body}
            </Text>
            <Text variant="caption" tone="muted">
              {item.audience === 'segment'
                ? t('business.announcements.toSegment', { segment: item.segmentName ?? '' })
                : t('business.announcements.toFollowers')}
              {' · '}
              {formatDateTime(
                item.publishedAt ?? item.scheduledFor ?? item.createdAt,
                locale,
                timezone,
              )}
            </Text>
          </View>
        </Card>
      ))}
      {list.hasNextPage ? (
        <Button
          variant="ghost"
          label={t('business.orders.loadMore')}
          loading={list.isFetchingNextPage}
          onPress={() => void list.fetchNextPage()}
        />
      ) : null}
    </Screen>
  );
}
