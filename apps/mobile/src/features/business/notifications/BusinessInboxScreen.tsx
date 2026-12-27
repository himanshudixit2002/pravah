import { type NotificationDto } from '@pravah/notifications';
import { Button, ListItem, Text, useTheme } from '@pravah/ui-native';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { parseDeepLink } from '@/lib/deeplinks';
import { unwrapAsync } from '@/lib/errors';
import { useContainer } from '@/providers/ContainerProvider';
import { useDeepLinks } from '@/providers/DeepLinkProvider';
import { formatDateTime, useLocale } from '../data/format';
import { businessKeys } from '../data/query-keys';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';

/**
 * The person's inbox in business mode, this business's notifications first: claims to review,
 * low stock, payments, orders. Opening one marks it read and goes where its link points.
 */
export function BusinessInboxScreen() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const back = useBack();
  const locale = useLocale();
  const container = useContainer();
  const queryClient = useQueryClient();
  const { open } = useDeepLinks();
  const { notifications } = useBusinessServices();
  const { userId, organizationId, timezone, actorContext } = useBusinessSession();
  const inbox = useInfiniteQuery({
    queryKey: businessKeys.inbox(userId),
    queryFn: ({ pageParam }) =>
      unwrapAsync(
        notifications.listInbox.execute(
          pageParam === null ? { limit: 30 } : { limit: 30, cursor: pageParam },
          actorContext(),
        ),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: businessKeys.inbox(userId) });
  };
  const markRead = useMutation({
    mutationFn: (ids: readonly string[]) =>
      unwrapAsync(notifications.markRead.execute({ ids: [...ids] }, actorContext())),
    onSuccess: refresh,
  });
  const markAll = useMutation({
    mutationFn: () => unwrapAsync(notifications.markAllRead.execute({}, actorContext())),
    onSuccess: refresh,
  });
  const items = inbox.data?.pages.flatMap((page) => page.items) ?? [];
  // This business's notifications first, each group newest first as the server sent them.
  const ordered = [
    ...items.filter((item) => item.organizationId === organizationId),
    ...items.filter((item) => item.organizationId !== organizationId),
  ];

  const openItem = (item: NotificationDto) => {
    if (item.readAt === null) markRead.mutate([item.id]);
    const target =
      item.deepLink === null ? null : parseDeepLink(item.deepLink, container.deepLinks);
    if (target !== null) open(target, 'notification');
  };

  return (
    <Screen
      title={t('business.inbox.title')}
      onBack={back}
      edges={['top', 'bottom']}
      headerRight={
        <Button
          variant="ghost"
          size="sm"
          label={t('business.inbox.markAll')}
          loading={markAll.isPending}
          disabled={items.every((item) => item.readAt !== null)}
          onPress={() => {
            markAll.mutate();
          }}
        />
      }
      state={
        inbox.isPending
          ? { status: 'loading' }
          : inbox.isError
            ? { status: 'error', error: inbox.error, onRetry: () => void inbox.refetch() }
            : items.length === 0
              ? {
                  status: 'empty',
                  title: t('business.inbox.emptyTitle'),
                  description: t('business.inbox.emptyDescription'),
                }
              : { status: 'ready' }
      }
      refreshing={inbox.isRefetching}
      onRefresh={() => void inbox.refetch()}
      testID="business-inbox-screen"
    >
      <View accessibilityRole="list">
        {ordered.map((item, index) => (
          <ListItem
            key={item.id}
            title={item.title}
            subtitle={`${item.body}\n${formatDateTime(item.createdAt, locale, timezone)}`}
            leading={
              <View
                className="h-2.5 w-2.5 rounded-full"
                style={{
                  backgroundColor: item.readAt === null ? theme.colors.accent : 'transparent',
                }}
                accessibilityLabel={item.readAt === null ? t('business.inbox.unread') : undefined}
              />
            }
            divider={index < ordered.length - 1}
            onPress={() => {
              openItem(item);
            }}
          />
        ))}
      </View>
      {inbox.hasNextPage ? (
        <Button
          variant="ghost"
          label={t('business.orders.loadMore')}
          loading={inbox.isFetchingNextPage}
          onPress={() => void inbox.fetchNextPage()}
        />
      ) : null}
      {items.some((item) => item.organizationId !== organizationId) ? (
        <Text variant="caption" tone="muted">
          {t('business.inbox.otherNote')}
        </Text>
      ) : null}
    </Screen>
  );
}
