import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrapAsync } from '@/lib/errors';
import { useRealtimeInvalidation } from '@/lib/realtime';
import {
  ORDERS_TABLE,
  type OrderDetailDto,
  type ProofInput,
  type TransitionInput,
} from '../data/gateways/orders';
import { requireService } from '../data/not-connected';
import { businessKeys } from '../data/query-keys';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { ORDER_GROUPS, type OrderGroup } from './order-actions';

/** Keeps every order screen live: a change to any of the organization's orders refetches them. */
export function useLiveOrders() {
  const { userId, organizationId } = useBusinessSession();
  const { orders } = useBusinessServices();
  useRealtimeInvalidation(
    { table: ORDERS_TABLE, filter: `organization_id=eq.${organizationId}` },
    businessKeys.orders.all(userId, organizationId),
    orders !== null,
  );
}

/** One board column, newest first, page by page. */
export function useOrderList(group: OrderGroup) {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { orders } = useBusinessServices();
  return useInfiniteQuery({
    queryKey: [...businessKeys.orders.all(userId, organizationId), 'list', group],
    queryFn: ({ pageParam }) =>
      unwrapAsync(
        requireService(orders, 'orders').listOrders(
          { statuses: ORDER_GROUPS[group], cursor: pageParam },
          actorContext(),
        ),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: orders !== null,
  });
}

export function useOrder(orderId: string) {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { orders } = useBusinessServices();
  return useQuery({
    queryKey: businessKeys.orders.order(userId, organizationId, orderId),
    queryFn: () => unwrapAsync(requireService(orders, 'orders').getOrder(orderId, actorContext())),
    enabled: orders !== null,
  });
}

/** After any update: the order screen shows the server's answer and the board refetches. */
function useOrderUpdated() {
  const { userId, organizationId } = useBusinessSession();
  const queryClient = useQueryClient();
  return (order: OrderDetailDto) => {
    queryClient.setQueryData(businessKeys.orders.order(userId, organizationId, order.id), order);
    void queryClient.invalidateQueries({
      queryKey: [...businessKeys.orders.all(userId, organizationId), 'list'],
    });
  };
}

export function useOrderTransition(orderId: string) {
  const { actorContext } = useBusinessSession();
  const { orders } = useBusinessServices();
  const updated = useOrderUpdated();
  return useMutation({
    mutationFn: (input: TransitionInput) =>
      unwrapAsync(requireService(orders, 'orders').transition(orderId, input, actorContext())),
    onSuccess: updated,
  });
}

export function useAddOrderNote(orderId: string) {
  const { actorContext } = useBusinessSession();
  const { orders } = useBusinessServices();
  const updated = useOrderUpdated();
  return useMutation({
    mutationFn: (note: string) =>
      unwrapAsync(requireService(orders, 'orders').addNote(orderId, note, actorContext())),
    onSuccess: updated,
  });
}

export function useCaptureProof(orderId: string) {
  const { actorContext } = useBusinessSession();
  const { orders } = useBusinessServices();
  const updated = useOrderUpdated();
  return useMutation({
    mutationFn: (proof: ProofInput) =>
      unwrapAsync(requireService(orders, 'orders').captureProof(orderId, proof, actorContext())),
    onSuccess: updated,
  });
}

export function useDeliveryStaff(enabled: boolean) {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { orders } = useBusinessServices();
  return useQuery({
    queryKey: [...businessKeys.orders.all(userId, organizationId), 'staff'],
    queryFn: () => unwrapAsync(requireService(orders, 'orders').listDeliveryStaff(actorContext())),
    enabled: orders !== null && enabled,
  });
}
