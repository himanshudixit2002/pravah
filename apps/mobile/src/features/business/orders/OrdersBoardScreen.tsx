import { Badge, Button, ListItem, Tabs, Text } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { type OrderStatus } from '../data/gateways/orders';
import { formatMoney, formatTime, useLocale } from '../data/format';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { ORDER_GROUP_KEYS, type OrderGroup } from './order-actions';
import { useLiveOrders, useOrderList } from './use-orders';

export const STATUS_TONES = {
  placed: 'accent',
  confirmed: 'info',
  packed: 'info',
  shipped: 'primary',
  out_for_delivery: 'primary',
  delivered: 'success',
  cancelled: 'neutral',
  returned: 'warning',
} as const satisfies Record<OrderStatus, string>;

/**
 * Orders tab: the board by status (new, preparing, on the way, done), live through Supabase
 * Realtime, each order opening its detail with the next steps.
 */
export function OrdersBoardScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const locale = useLocale();
  const { orders } = useBusinessServices();
  const { timezone } = useBusinessSession();
  const [group, setGroup] = useState<OrderGroup>('new');
  useLiveOrders();
  const list = useOrderList(group);
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];

  const state =
    orders === null
      ? ({ status: 'ready' } as const)
      : list.isPending
        ? ({ status: 'loading' } as const)
        : list.isError
          ? ({ status: 'error', error: list.error, onRetry: () => void list.refetch() } as const)
          : ({ status: 'ready' } as const);

  return (
    <Screen
      title={t('business.orders.title')}
      refreshing={list.isRefetching}
      onRefresh={orders === null ? undefined : () => void list.refetch()}
      testID="orders-screen"
    >
      {orders === null ? (
        <UnavailableNotice description={t('business.unavailable.orders')} />
      ) : (
        <>
          <Tabs<OrderGroup>
            accessibilityLabel={t('business.orders.groupsLabel')}
            value={group}
            onChange={setGroup}
            scrollable
            items={ORDER_GROUP_KEYS.map((key) => ({
              value: key,
              label: t(`business.orders.groups.${key}`),
            }))}
          />
          {state.status === 'ready' && items.length === 0 ? (
            <Text tone="muted" testID="orders-empty">
              {t(`business.orders.empty.${group}`)}
            </Text>
          ) : null}
        </>
      )}
      <View accessibilityRole="list">
        {state.status === 'loading' || state.status === 'error'
          ? null
          : items.map((order, index) => (
              <ListItem
                key={order.id}
                title={t('business.orders.rowTitle', {
                  number: order.number,
                  customer: order.customerName,
                })}
                subtitle={t('business.orders.rowSubtitle', {
                  items: order.itemCount,
                  total: formatMoney(order.total, locale),
                  time: formatTime(order.placedAt, locale, timezone),
                })}
                trailing={
                  <Badge
                    label={t(`business.orders.status.${order.status}`)}
                    tone={STATUS_TONES[order.status]}
                    size="sm"
                  />
                }
                divider={index < items.length - 1}
                onPress={() => {
                  router.push({
                    pathname: '/manage/orders/[orderId]',
                    params: { orderId: order.id },
                  });
                }}
              />
            ))}
      </View>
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
