import { type Money } from '@pravah/kernel';
import { type GatewayEvent } from '../../domain/gateway-event';

function amount(money: Money): { amountMinor: string; currency: string } {
  return { amountMinor: money.amount.toString(), currency: money.currency.code };
}

function optionalMinor(money: Money | null): string | null {
  return money === null ? null : money.amount.toString();
}

/**
 * The normalized event as `payments_apply_webhook` reads it (`p_event`): camelCase keys, amounts in
 * minor units as strings (never floats), ISO instants. One shape for every provider.
 */
export function gatewayEventJson(event: GatewayEvent): Record<string, unknown> {
  const base = { kind: event.kind, at: event.at.toISOString(), notes: { ...event.notes } };
  switch (event.kind) {
    case 'payment.authorized':
      return {
        ...base,
        gatewayPaymentId: event.gatewayPaymentId,
        gatewayOrderId: event.gatewayOrderId,
        method: event.method,
        ...amount(event.amount),
      };
    case 'payment.captured':
    case 'payment_link.paid':
    case 'subscription.charged':
      return {
        ...base,
        gatewayPaymentId: event.gatewayPaymentId,
        gatewayOrderId: 'gatewayOrderId' in event ? event.gatewayOrderId : null,
        gatewayLinkId: 'gatewayLinkId' in event ? event.gatewayLinkId : null,
        gatewaySubscriptionId:
          'gatewaySubscriptionId' in event ? event.gatewaySubscriptionId : null,
        method: event.method,
        feeMinor: optionalMinor(event.fee),
        taxMinor: optionalMinor(event.tax),
        ...amount(event.amount),
      };
    case 'payment.failed':
      return {
        ...base,
        gatewayPaymentId: event.gatewayPaymentId,
        gatewayOrderId: event.gatewayOrderId,
        reason: event.reason,
        ...amount(event.amount),
      };
    case 'refund.created':
    case 'refund.processed':
    case 'refund.failed':
      return {
        ...base,
        gatewayRefundId: event.gatewayRefundId,
        gatewayPaymentId: event.gatewayPaymentId,
        reason: event.reason,
        ...amount(event.amount),
      };
    case 'payment_link.cancelled':
    case 'payment_link.expired':
      return { ...base, gatewayLinkId: event.gatewayLinkId };
    case 'subscription.updated':
      return {
        ...base,
        gatewaySubscriptionId: event.gatewaySubscriptionId,
        status: event.status,
        reason: event.reason,
      };
    case 'transfer.processed':
    case 'transfer.failed':
    case 'transfer.reversed':
      return {
        ...base,
        gatewayTransferId: event.gatewayTransferId,
        gatewayPaymentId: event.gatewayPaymentId,
        reason: event.reason,
        ...amount(event.amount),
      };
    case 'ignored':
      return { ...base, eventType: event.eventType };
  }
}
