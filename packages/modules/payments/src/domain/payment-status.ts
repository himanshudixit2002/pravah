import { type PaymentStatus } from './constants';
import { defineStateMachine } from './state-machine';

export const PAYMENT_EVENTS = [
  'authorize',
  'capture',
  'fail',
  'cancel',
  'refund_partial',
  'refund_full',
] as const;
export type PaymentEvent = (typeof PAYMENT_EVENTS)[number];

/**
 * One payment row stands for one gateway order. An order can see several attempts: a failed attempt
 * may be followed by an authorized or captured one, so `failed` is not terminal. A captured fact is
 * money that moved, so even a cancelled order (an expired link) accepts it. Mirrored by
 * `app.payments_next_status` in the migration; both are tested against the same table.
 */
export const paymentStateMachine = defineStateMachine<PaymentStatus, PaymentEvent>('payment', {
  created: { authorize: 'authorized', capture: 'captured', fail: 'failed', cancel: 'cancelled' },
  authorized: { capture: 'captured', fail: 'failed' },
  failed: { authorize: 'authorized', capture: 'captured', fail: 'failed', cancel: 'cancelled' },
  captured: { refund_partial: 'captured', refund_full: 'refunded' },
  refunded: {},
  cancelled: { capture: 'captured' },
});

/** Statuses in which money has moved to the platform or the business. */
export function isSettledStatus(status: PaymentStatus): boolean {
  return status === 'captured' || status === 'refunded';
}

/** Statuses in which the customer may still (re)open checkout for the order. */
export function isCheckoutOpen(status: PaymentStatus): boolean {
  return status === 'created' || status === 'failed';
}
