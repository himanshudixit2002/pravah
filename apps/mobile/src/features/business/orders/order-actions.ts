import { type OrderAction, type OrderSummaryDto } from '../data/gateways/orders';

/** What the business must give before an update goes through. */
export type ActionInput =
  /** Only an optional note. */
  | 'note'
  /** Courier name and tracking. */
  | 'courier'
  /** Who from the staff delivers. */
  | 'assignee'
  /** A photo at the door or the customer's OTP (the proof screen). */
  | 'proof'
  /** A reason, for cancelling or recording a return. */
  | 'reason';

export interface OrderActionView {
  readonly action: OrderAction;
  readonly emphasis: 'primary' | 'secondary' | 'destructive';
  readonly input: ActionInput;
  /** Why the action cannot be taken yet (shown under the disabled button). */
  readonly blockedBy: 'awaitingPayment' | null;
}

type OrderFacts = Pick<
  OrderSummaryDto,
  'status' | 'fulfilmentMethod' | 'paymentMode' | 'paymentStatus'
>;

const CANCEL: OrderActionView = {
  action: 'cancel',
  emphasis: 'destructive',
  input: 'reason',
  blockedBy: null,
};

/**
 * The status updates a business member may make now, in the order they are offered. Mirrors the
 * orders-fulfillment state machine for the business actor (`checkTransition`): an online-payment
 * order is confirmed only once paid; pickups are handed over from "packed"; courier orders are
 * shipped, then optionally marked out for delivery (the courier's last mile); own-staff orders
 * go out for delivery with an assignee; deliveries are completed with a photo or OTP; the
 * business may cancel until the order ships and record a return after delivery.
 */
export function businessActions(order: OrderFacts): OrderActionView[] {
  const { status, fulfilmentMethod: method } = order;
  switch (status) {
    case 'placed': {
      const unpaidOnline = order.paymentMode === 'pay_online' && order.paymentStatus !== 'paid';
      return [
        {
          action: 'confirm',
          emphasis: 'primary',
          input: 'note',
          blockedBy: unpaidOnline ? 'awaitingPayment' : null,
        },
        CANCEL,
      ];
    }
    case 'confirmed':
      return [{ action: 'pack', emphasis: 'primary', input: 'note', blockedBy: null }, CANCEL];
    case 'packed': {
      const next: OrderActionView =
        method === 'pickup'
          ? { action: 'deliver', emphasis: 'primary', input: 'note', blockedBy: null }
          : method === 'courier'
            ? { action: 'ship', emphasis: 'primary', input: 'courier', blockedBy: null }
            : { action: 'start_delivery', emphasis: 'primary', input: 'assignee', blockedBy: null };
      return [next, CANCEL];
    }
    case 'shipped':
      return [
        { action: 'deliver', emphasis: 'primary', input: 'proof', blockedBy: null },
        { action: 'start_delivery', emphasis: 'secondary', input: 'note', blockedBy: null },
      ];
    case 'out_for_delivery':
      return [{ action: 'deliver', emphasis: 'primary', input: 'proof', blockedBy: null }];
    case 'delivered':
      return [{ action: 'return', emphasis: 'destructive', input: 'reason', blockedBy: null }];
    case 'cancelled':
    case 'returned':
      return [];
  }
}

/** Board columns: what is new, being prepared, on its way, and finished. */
export const ORDER_GROUPS = {
  new: ['placed'],
  preparing: ['confirmed', 'packed'],
  onTheWay: ['shipped', 'out_for_delivery'],
  done: ['delivered', 'cancelled', 'returned'],
} as const;

export type OrderGroup = keyof typeof ORDER_GROUPS;

/** The columns in board order. */
export const ORDER_GROUP_KEYS: readonly OrderGroup[] = ['new', 'preparing', 'onTheWay', 'done'];
