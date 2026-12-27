import * as WebBrowser from 'expo-web-browser';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { CancelOrderSheet } from '@/features/customer/purchases/CancelOrderSheet';
import { OrderDetailView } from '@/features/customer/purchases/OrderDetailView';
import { canCancelOrder, canRequestReturn } from '@/features/customer/purchases/order-steps';
import { useCancelOrder, useOrder } from '@/features/customer/purchases/use-purchases';
import { InlineError } from '@/features/customer/shared/components/InlineError';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useCustomerErrorMessage } from '@/features/customer/shared/use-customer-error';
import { useNow } from '@/features/customer/shared/use-now';

/** Live order tracking with proof of delivery, cancellation and the way to a return. */
export default function OrderScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const nowMs = useNow();
  const describe = useCustomerErrorMessage();
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const order = useOrder(orderId);
  const cancel = useCancelOrder();
  const [cancelOpen, setCancelOpen] = useState(false);
  const stateOf = useScreenStateOf();
  const data = order.query.data;

  return (
    <Screen
      title={t('customer.orders.title')}
      subtitle={data?.businessName}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(order.query, {
        available: order.available,
        unavailableDescription: t('customer.unavailable.order'),
        skeleton: <DetailSkeleton />,
      })}
      refreshing={order.query.isRefetching}
      onRefresh={order.available ? () => void order.query.refetch() : undefined}
      testID="order-screen"
    >
      {data ? (
        <>
          <OrderDetailView
            order={data}
            canCancel={canCancelOrder(data)}
            canReturn={canRequestReturn(data, nowMs)}
            cancelling={cancel.isPending}
            onCancel={() => {
              setCancelOpen(true);
            }}
            onRequestReturn={() => {
              router.push({ pathname: '/purchases/orders/[orderId]/return', params: { orderId } });
            }}
            onOpenTracking={(url) => void WebBrowser.openBrowserAsync(url)}
            onOpenInvoice={(invoiceId) => {
              router.push({ pathname: '/purchases/invoices/[invoiceId]', params: { invoiceId } });
            }}
            onOpenBusiness={() => {
              router.push({ pathname: '/business/[slug]', params: { slug: data.businessSlug } });
            }}
          />
          <InlineError error={cancel.error === null ? null : describe(cancel.error)} />
          <CancelOrderSheet
            open={cancelOpen}
            submitting={cancel.isPending}
            onClose={() => {
              setCancelOpen(false);
            }}
            onConfirm={(reason) => {
              cancel.mutate(
                { orderId, reason, expectedVersion: data.version },
                {
                  onSettled: () => {
                    setCancelOpen(false);
                  },
                },
              );
            }}
          />
        </>
      ) : null}
    </Screen>
  );
}
