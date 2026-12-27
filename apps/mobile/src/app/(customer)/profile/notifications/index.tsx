import Ionicons from '@expo/vector-icons/Ionicons';
import { type NotificationDto } from '@pravah/notifications';
import { Button, IconButton, PullToRefreshList, SegmentedControl, useTheme } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useErrorMessage } from '@/hooks/useErrorMessage';
import { parseDeepLink } from '@/lib/deeplinks';
import { useContainer } from '@/providers/ContainerProvider';
import { useDeepLinks } from '@/providers/DeepLinkProvider';
import { NotificationRow } from '@/features/customer/notifications/NotificationRow';
import {
  useInbox,
  useMarkRead,
  useUnreadCount,
  type InboxFilter,
} from '@/features/customer/notifications/use-notifications';

/** The in-app inbox: every notification, unread first in weight, each opening its exact screen. */
export default function NotificationsScreen() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const router = useRouter();
  const back = useBack();
  const container = useContainer();
  const { open } = useDeepLinks();
  const describeError = useErrorMessage();
  const [filter, setFilter] = useState<InboxFilter>('all');
  const inbox = useInbox(filter);
  const unread = useUnreadCount();
  const { markOne, markAll } = useMarkRead();
  const items = inbox.data?.pages.flatMap((page) => page.items) ?? [];
  const unreadCount = unread.data?.count ?? 0;

  const openNotification = (notification: NotificationDto) => {
    if (notification.readAt === null) markOne.mutate(notification.id);
    const target =
      notification.deepLink === null ? null : parseDeepLink(notification.deepLink, container.deepLinks);
    if (target !== null) open(target, 'link');
  };

  return (
    <Screen
      title={t('customer.notifications.title')}
      onBack={back}
      edges={['top', 'bottom']}
      scroll={false}
      headerRight={
        <IconButton
          icon={<Ionicons name="settings-outline" size={20} color={theme.colors.foreground} />}
          accessibilityLabel={t('customer.notifications.preferences')}
          variant="ghost"
          onPress={() => {
            router.push('/profile/notifications/preferences');
          }}
        />
      }
      testID="notifications-screen"
    >
      <View className="flex-row items-center gap-3">
        <View className="flex-1">
          <SegmentedControl<InboxFilter>
            accessibilityLabel={t('customer.notifications.filterLabel')}
            value={filter}
            onChange={setFilter}
            size="sm"
            options={[
              { value: 'all', label: t('customer.notifications.all') },
              {
                value: 'unread',
                label: t('customer.notifications.unreadTab'),
                badge: unreadCount > 0 ? unreadCount : undefined,
              },
            ]}
          />
        </View>
        <Button
          size="sm"
          variant="ghost"
          label={t('customer.notifications.markAll')}
          disabled={unreadCount === 0}
          loading={markAll.isPending}
          onPress={() => {
            markAll.mutate();
          }}
        />
      </View>
      <View className="flex-1">
        <PullToRefreshList<NotificationDto>
          data={items}
          status={inbox.isPending ? 'loading' : inbox.isError ? 'error' : 'ready'}
          renderItem={({ item }) => (
            <NotificationRow
              notification={item}
              onPress={() => {
                openNotification(item);
              }}
            />
          )}
          keyExtractor={(item) => item.id}
          refreshing={inbox.isRefetching && !inbox.isFetchingNextPage}
          onRefresh={() => void inbox.refetch()}
          hasMore={inbox.hasNextPage}
          loadingMore={inbox.isFetchingNextPage}
          onEndReached={() => void inbox.fetchNextPage()}
          emptyState={{
            title:
              filter === 'unread'
                ? t('customer.notifications.noUnread')
                : t('customer.notifications.emptyTitle'),
            description: t('customer.notifications.emptyDescription'),
          }}
          errorState={{
            title: t('errors.title'),
            description: inbox.error === null ? undefined : describeError(inbox.error).message,
            retryLabel: t('common.retry'),
          }}
          onRetry={() => void inbox.refetch()}
        />
      </View>
    </Screen>
  );
}
