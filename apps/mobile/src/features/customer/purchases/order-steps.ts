import { type BadgeTone, type TimelineItem } from '@pravah/ui-native';
import {
  type FulfilmentMethod,
  type OrderDetail,
  type OrderStatus,
  type OrderTimestamps,
} from '../data/purchases';

export const ORDER_STATUS_KEYS = {
  placed: 'customer.orders.status.placed',
  confirmed: 'customer.orders.status.confirmed',
  packed: 'customer.orders.status.packed',
  shipped: 'customer.orders.status.shipped',
  out_for_delivery: 'customer.orders.status.out_for_delivery',
  delivered: 'customer.orders.status.delivered',
  cancelled: 'customer.orders.status.cancelled',
  returned: 'customer.orders.status.returned',
} as const satisfies Record<OrderStatus, string>;

export function orderTone(status: OrderStatus): BadgeTone {
  switch (status) {
    case 'placed':
      return 'info';
    case 'confirmed':
    case 'packed':
    case 'shipped':
    case 'out_for_delivery':
      return 'warning';
    case 'delivered':
      return 'success';
    case 'cancelled':
      return 'danger';
    case 'returned':
      return 'neutral';
  }
}

/** The step a status label names on the timeline (pickup orders are "ready" when packed). */
export type OrderStepKey =
  | 'placed'
  | 'confirmed'
  | 'packed'
  | 'readyForPickup'
  | 'shipped'
  | 'outForDelivery'
  | 'delivered'
  | 'pickedUp'
  | 'cancelled'
  | 'returned';

interface Step {
  readonly key: OrderStepKey;
  readonly status: OrderStatus;
  readonly at: keyof OrderTimestamps;
}

/**
 * The happy path per fulfilment method (orders-fulfillment's transition table):
 * pickup: placed → confirmed → packed (ready) → delivered (picked up);
 * own delivery: … → packed → out for delivery → delivered;
 * courier: … → packed → shipped → (out for delivery) → delivered.
 */
function pathFor(method: FulfilmentMethod): readonly Step[] {
  const start: readonly Step[] = [
    { key: 'placed', status: 'placed', at: 'placedAt' },
    { key: 'confirmed', status: 'confirmed', at: 'confirmedAt' },
  ];
  switch (method) {
    case 'pickup':
      return [
        ...start,
        { key: 'readyForPickup', status: 'packed', at: 'packedAt' },
        { key: 'pickedUp', status: 'delivered', at: 'deliveredAt' },
      ];
    case 'own_delivery':
      return [
        ...start,
        { key: 'packed', status: 'packed', at: 'packedAt' },
        { key: 'outForDelivery', status: 'out_for_delivery', at: 'outForDeliveryAt' },
        { key: 'delivered', status: 'delivered', at: 'deliveredAt' },
      ];
    case 'courier':
      return [
        ...start,
        { key: 'packed', status: 'packed', at: 'packedAt' },
        { key: 'shipped', status: 'shipped', at: 'shippedAt' },
        { key: 'outForDelivery', status: 'out_for_delivery', at: 'outForDeliveryAt' },
        { key: 'delivered', status: 'delivered', at: 'deliveredAt' },
      ];
  }
}

const RANK: Record<OrderStatus, number> = {
  placed: 0,
  confirmed: 1,
  packed: 2,
  shipped: 3,
  out_for_delivery: 4,
  delivered: 5,
  returned: 6,
  cancelled: -1,
};

export type OrderForSteps = Pick<OrderDetail, 'status' | 'fulfilmentMethod' | 'timestamps'>;

/**
 * Timeline steps for the order's live status. Reached steps are done (with their time), the
 * current one is active, later ones pending. A cancelled order ends with an error step after the
 * last reached step; a courier order delivered without an "out for delivery" scan skips it.
 */
export function orderSteps(
  order: OrderForSteps,
  label: (key: OrderStepKey) => string,
  formatTime: (iso: string) => string,
): TimelineItem[] {
  const path = pathFor(order.fulfilmentMethod);
  const time = (step: Step): string | undefined => {
    const at = order.timestamps[step.at];
    return at === null ? undefined : formatTime(at);
  };

  if (order.status === 'cancelled') {
    const reached = path.filter((step) => order.timestamps[step.at] !== null);
    const cancelledAt = order.timestamps.cancelledAt;
    return [
      ...reached.map((step) => ({ id: step.key, title: label(step.key), time: time(step), status: 'done' as const })),
      {
        id: 'cancelled',
        title: label('cancelled'),
        time: cancelledAt === null ? undefined : formatTime(cancelledAt),
        status: 'error' as const,
      },
    ];
  }

  const current = RANK[order.status];
  const steps: TimelineItem[] = path
    .filter(
      (step) =>
        // A courier's optional last-mile step disappears once the order was delivered without it.
        !(step.status === 'out_for_delivery' &&
          order.fulfilmentMethod === 'courier' &&
          current >= RANK.delivered &&
          order.timestamps.outForDeliveryAt === null),
    )
    .map((step) => {
      const rank = RANK[step.status];
      const status = rank < current || (rank === current && step.status === 'delivered')
        ? 'done'
        : rank === current
          ? 'active'
          : 'pending';
      return { id: step.key, title: label(step.key), time: time(step), status };
    });

  if (order.status === 'returned') {
    const returnedAt = order.timestamps.returnedAt;
    steps.push({
      id: 'returned',
      title: label('returned'),
      time: returnedAt === null ? undefined : formatTime(returnedAt),
      status: 'done',
    });
  }
  return steps;
}

/** A customer may cancel until the order is packed (orders-fulfillment `CANCELLABLE_BY`). */
export function canCancelOrder(order: Pick<OrderDetail, 'status'>): boolean {
  return order.status === 'placed' || order.status === 'confirmed';
}

/** Returns open after delivery, inside the return window, with no return already open. */
export function canRequestReturn(
  order: Pick<OrderDetail, 'status' | 'returnDeadline' | 'returns'>,
  nowMs: number,
): boolean {
  if (order.status !== 'delivered' || order.returnDeadline === null) return false;
  const deadline = Date.parse(order.returnDeadline);
  if (Number.isNaN(deadline) || deadline <= nowMs) return false;
  return !order.returns.some((request) => request.status === 'requested' || request.status === 'approved');
}

/** Who brings the order: the business itself, a named courier, or the customer picks it up. */
export type DeliveredBy =
  | { readonly kind: 'pickup' }
  | { readonly kind: 'business' }
  | { readonly kind: 'courier'; readonly name: string | null };

export function deliveredBy(order: Pick<OrderDetail, 'fulfilmentMethod' | 'courierName'>): DeliveredBy {
  switch (order.fulfilmentMethod) {
    case 'pickup':
      return { kind: 'pickup' };
    case 'own_delivery':
      return { kind: 'business' };
    case 'courier':
      return { kind: 'courier', name: order.courierName };
  }
}
