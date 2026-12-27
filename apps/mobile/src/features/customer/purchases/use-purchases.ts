import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DomainFailure, unwrapAsync } from '@/lib/errors';
import { useRealtimeInvalidation } from '@/lib/realtime';
import { useContainer } from '@/providers/ContainerProvider';
import { useCustomerSources } from '../data/CustomerSourcesProvider';
import { CustomerErrors } from '../data/errors';
import {
  type InvoiceDetail,
  type InvoiceSummary,
  type OrderDetail,
  type OrderSummary,
  type Paged,
  type ReturnLineInput,
} from '../data/purchases';
import { customerKeys } from '../data/query-keys';
import {
  useSourceInfiniteQuery,
  useSourceQuery,
  type SourcedInfiniteQuery,
  type SourcedQuery,
} from '../data/use-source-query';
import { useViewer } from '../shared/use-viewer';

export function useMyInvoices(): SourcedInfiniteQuery<Paged<InvoiceSummary>> {
  const { purchases } = useCustomerSources();
  const viewer = useViewer();
  return useSourceInfiniteQuery({
    source: purchases,
    queryKey: customerKeys.sales.invoices(viewer.key),
    run: (source, cursor) => unwrapAsync(source.listMyInvoices({ cursor }, viewer.actor())),
    nextCursor: (page) => page.nextCursor,
    enabled: viewer.signedIn,
  });
}

/** The customer's orders; any status change arrives over Realtime (RLS: own rows only). */
export function useMyOrders(): SourcedInfiniteQuery<Paged<OrderSummary>> {
  const { purchases } = useCustomerSources();
  const viewer = useViewer();
  const key = customerKeys.orders.mine(viewer.key);
  useRealtimeInvalidation(
    { table: 'orders', filter: `user_id=eq.${viewer.userId ?? ''}` },
    key,
    purchases !== null && viewer.signedIn,
  );
  return useSourceInfiniteQuery({
    source: purchases,
    queryKey: key,
    run: (source, cursor) => unwrapAsync(source.listMyOrders({ cursor }, viewer.actor())),
    nextCursor: (page) => page.nextCursor,
    enabled: viewer.signedIn,
  });
}

export function useInvoice(invoiceId: string): SourcedQuery<InvoiceDetail> {
  const { purchases } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: purchases,
    queryKey: customerKeys.sales.invoice(viewer.key, invoiceId),
    run: (source) => unwrapAsync(source.getInvoice({ invoiceId }, viewer.actor())),
    enabled: viewer.signedIn && invoiceId !== '',
  });
}

/** Live order tracking: the order row and its history refresh as the business moves it. */
export function useOrder(orderId: string): SourcedQuery<OrderDetail> {
  const { purchases } = useCustomerSources();
  const viewer = useViewer();
  const key = customerKeys.orders.track(viewer.key, orderId);
  useRealtimeInvalidation(
    { table: 'orders', event: 'UPDATE', filter: `id=eq.${orderId}` },
    key,
    purchases !== null && viewer.signedIn && orderId !== '',
  );
  return useSourceQuery({
    source: purchases,
    queryKey: key,
    run: (source) => unwrapAsync(source.trackOrder({ orderId }, viewer.actor())),
    enabled: viewer.signedIn && orderId !== '',
  });
}

function unavailable(): Promise<never> {
  return Promise.reject(new DomainFailure(CustomerErrors.SourceUnavailable()));
}

export function useCancelOrder() {
  const { purchases } = useCustomerSources();
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { readonly orderId: string; readonly reason: string; readonly expectedVersion: number }) =>
      purchases === null ? unavailable() : unwrapAsync(purchases.cancelOrder(input, viewer.actor())),
    onSuccess: (order) => {
      container.haptics.play('actionConfirmed');
      queryClient.setQueryData(customerKeys.orders.track(viewer.key, order.id), order);
      void queryClient.invalidateQueries({ queryKey: customerKeys.orders.mine(viewer.key) });
    },
    onError: () => {
      container.haptics.play('actionFailed');
    },
  });
}

export function useRequestReturn() {
  const { purchases } = useCustomerSources();
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      readonly orderId: string;
      readonly reason: string;
      readonly lines: readonly ReturnLineInput[];
    }) =>
      purchases === null ? unavailable() : unwrapAsync(purchases.requestReturn(input, viewer.actor())),
    onSuccess: (_request, input) => {
      container.haptics.play('actionConfirmed');
      void queryClient.invalidateQueries({
        queryKey: customerKeys.orders.track(viewer.key, input.orderId),
      });
    },
    onError: () => {
      container.haptics.play('actionFailed');
    },
  });
}
