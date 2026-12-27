import Ionicons from '@expo/vector-icons/Ionicons';
import { Button, Card, Text, useTheme } from '@pravah/ui-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { itemCount } from '@/features/customer/cart/cart';
import { useCart } from '@/features/customer/cart/use-cart';
import { PurchaseRow } from '@/features/customer/purchases/PurchaseRow';
import { mergePurchases } from '@/features/customer/purchases/timeline';
import { useMyInvoices, useMyOrders } from '@/features/customer/purchases/use-purchases';
import { InlineState } from '@/features/customer/shared/components/InlineState';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useForwardParam } from '@/features/customer/shared/use-forward-param';
import { useFormatters } from '@/features/customer/shared/use-formatters';

/** One timeline of bills and orders from every linked business, and who delivers what. */
export default function PurchasesScreen() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const router = useRouter();
  const fmt = useFormatters();
  const params = useLocalSearchParams<{ orderId?: string; invoiceId?: string }>();
  useForwardParam('orderId', params.orderId, (orderId) => ({
    pathname: '/purchases/orders/[orderId]',
    params: { orderId },
  }));
  useForwardParam('invoiceId', params.invoiceId, (invoiceId) => ({
    pathname: '/purchases/invoices/[invoiceId]',
    params: { invoiceId },
  }));
  const invoices = useMyInvoices();
  const orders = useMyOrders();
  const { cart } = useCart();
  const stateOf = useScreenStateOf();
  const units = itemCount(cart);

  const entries = mergePurchases(
    {
      items: invoices.query.data?.pages.flatMap((page) => page.items) ?? [],
      hasMore: invoices.query.hasNextPage,
    },
    {
      items: orders.query.data?.pages.flatMap((page) => page.items) ?? [],
      hasMore: orders.query.hasNextPage,
    },
  );
  const hasMore = invoices.query.hasNextPage || orders.query.hasNextPage;
  const loadingMore = invoices.query.isFetchingNextPage || orders.query.isFetchingNextPage;
  // Both lists come from separate modules; the screen waits for the slower one before it is ready.
  const pending = invoices.query.isPending || orders.query.isPending;

  return (
    <Screen
      title={t('customer.purchases.title')}
      subtitle={t('customer.purchases.subtitle')}
      refreshing={invoices.query.isRefetching || orders.query.isRefetching}
      onRefresh={
        invoices.available
          ? () => {
              void invoices.query.refetch();
              void orders.query.refetch();
            }
          : undefined
      }
      testID="purchases-screen"
    >
      {units > 0 ? (
        <Card
          variant="filled"
          padding="md"
          onPress={() => {
            router.push('/purchases/cart');
          }}
          accessibilityLabel={t('customer.cart.open', { n: units })}
          testID="purchases-cart"
        >
          <View className="flex-row items-center gap-3">
            <Ionicons name="cart-outline" size={22} color={theme.colors.primary} />
            <Text variant="label" className="flex-1">
              {t('customer.cart.open', { n: units })}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={theme.colors.mutedForeground} />
          </View>
        </Card>
      ) : null}
      <InlineState
        state={stateOf(
          {
            status: pending ? 'pending' : invoices.query.isError ? 'error' : orders.query.isError ? 'error' : 'success',
            data: pending ? undefined : entries,
            error: invoices.query.error ?? orders.query.error,
            isRefetching: invoices.query.isRefetching || orders.query.isRefetching,
            refetch: () => Promise.all([invoices.query.refetch(), orders.query.refetch()]),
          },
          {
            available: invoices.available && orders.available,
            unavailableDescription: t('customer.unavailable.purchases'),
            isEmpty: (items) => items.length === 0,
            empty: {
              title: t('customer.purchases.emptyTitle'),
              description: t('customer.purchases.emptyDescription'),
              action: {
                label: t('customer.purchases.linkBusinesses'),
                onPress: () => {
                  router.push('/profile/linked-businesses');
                },
              },
            },
          },
        )}
      >
        <View>
          {entries.map((entry) => (
            <PurchaseRow
              key={entry.id}
              entry={entry}
              fmt={fmt}
              onPress={() => {
                if (entry.kind === 'order') {
                  router.push({ pathname: '/purchases/orders/[orderId]', params: { orderId: entry.order.id } });
                } else {
                  router.push({
                    pathname: '/purchases/invoices/[invoiceId]',
                    params: { invoiceId: entry.invoice.id },
                  });
                }
              }}
            />
          ))}
        </View>
        {hasMore ? (
          <Button
            variant="ghost"
            label={t('customer.purchases.more')}
            loading={loadingMore}
            onPress={() => {
              if (invoices.query.hasNextPage) void invoices.query.fetchNextPage();
              if (orders.query.hasNextPage) void orders.query.fetchNextPage();
            }}
            fullWidth
          />
        ) : null}
      </InlineState>
    </Screen>
  );
}
