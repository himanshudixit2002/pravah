import { type Money } from '@pravah/kernel';
import { type GatewaySubscriptionStatus, type PaymentMethod } from './constants';
import { type GatewayNotes } from './notes';

/**
 * A webhook after provider-specific parsing: every provider's adapter maps its payloads onto these
 * kinds, so the state machine and the SQL twin never see provider JSON. One webhook is one event.
 */
interface GatewayEventBase {
  readonly at: Date;
  readonly notes: GatewayNotes;
}

export interface PaymentAuthorizedEvent extends GatewayEventBase {
  readonly kind: 'payment.authorized';
  readonly gatewayPaymentId: string;
  readonly gatewayOrderId: string | null;
  readonly amount: Money;
  readonly method: PaymentMethod;
}

export interface PaymentCapturedEvent extends GatewayEventBase {
  readonly kind: 'payment.captured';
  readonly gatewayPaymentId: string;
  readonly gatewayOrderId: string | null;
  readonly amount: Money;
  readonly fee: Money | null;
  readonly tax: Money | null;
  readonly method: PaymentMethod;
}

export interface PaymentFailedEvent extends GatewayEventBase {
  readonly kind: 'payment.failed';
  readonly gatewayPaymentId: string;
  readonly gatewayOrderId: string | null;
  readonly amount: Money;
  readonly reason: string;
}

export interface RefundEvent extends GatewayEventBase {
  readonly kind: 'refund.created' | 'refund.processed' | 'refund.failed';
  readonly gatewayRefundId: string;
  readonly gatewayPaymentId: string;
  readonly amount: Money;
  readonly reason: string | null;
}

export interface PaymentLinkPaidEvent extends GatewayEventBase {
  readonly kind: 'payment_link.paid';
  readonly gatewayLinkId: string;
  readonly gatewayPaymentId: string;
  readonly gatewayOrderId: string | null;
  readonly amount: Money;
  readonly fee: Money | null;
  readonly tax: Money | null;
  readonly method: PaymentMethod;
}

export interface PaymentLinkClosedEvent extends GatewayEventBase {
  readonly kind: 'payment_link.cancelled' | 'payment_link.expired';
  readonly gatewayLinkId: string;
}

export interface SubscriptionChargedEvent extends GatewayEventBase {
  readonly kind: 'subscription.charged';
  readonly gatewaySubscriptionId: string;
  readonly gatewayPaymentId: string;
  readonly amount: Money;
  readonly fee: Money | null;
  readonly tax: Money | null;
  readonly method: PaymentMethod;
}

export interface SubscriptionUpdatedEvent extends GatewayEventBase {
  readonly kind: 'subscription.updated';
  readonly gatewaySubscriptionId: string;
  readonly status: GatewaySubscriptionStatus;
  readonly reason: string | null;
}

export interface TransferEvent extends GatewayEventBase {
  readonly kind: 'transfer.processed' | 'transfer.failed' | 'transfer.reversed';
  readonly gatewayTransferId: string;
  readonly gatewayPaymentId: string | null;
  readonly amount: Money;
  readonly reason: string | null;
}

/** Stored for the audit trail but not acted on (for example `order.paid`, which repeats a capture). */
export interface IgnoredEvent extends GatewayEventBase {
  readonly kind: 'ignored';
  readonly eventType: string;
}

export type GatewayEvent =
  | PaymentAuthorizedEvent
  | PaymentCapturedEvent
  | PaymentFailedEvent
  | RefundEvent
  | PaymentLinkPaidEvent
  | PaymentLinkClosedEvent
  | SubscriptionChargedEvent
  | SubscriptionUpdatedEvent
  | TransferEvent
  | IgnoredEvent;

export type GatewayEventKind = GatewayEvent['kind'];

/** Events that change one payment found by gateway id, order id or our id in the notes. */
export type PaymentScopedEvent =
  PaymentAuthorizedEvent | PaymentCapturedEvent | PaymentFailedEvent | RefundEvent;

export function isPaymentScoped(event: GatewayEvent): event is PaymentScopedEvent {
  return (
    event.kind === 'payment.authorized' ||
    event.kind === 'payment.captured' ||
    event.kind === 'payment.failed' ||
    event.kind === 'refund.created' ||
    event.kind === 'refund.processed' ||
    event.kind === 'refund.failed'
  );
}

/** Subscription statuses in which the gateway gave up (or is retrying) a charge: dunning signals. */
export function isDunningStatus(status: GatewaySubscriptionStatus): boolean {
  return status === 'pending' || status === 'halted';
}
