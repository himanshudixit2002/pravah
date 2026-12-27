import { type Money } from '@pravah/kernel';
import { pendingEvent, type PendingEvent } from './pending-event';
import { type PaymentProps } from './payment-props';
import { type RefundProps } from './refund';

function moneyJson(money: Money): { amount: string; currency: string } {
  return { amount: money.amount.toString(), currency: money.currency.code };
}

/**
 * Payload builders for the three catalog events. The SQL twins (`app.payments_*_payload`) build the
 * same objects field for field; the event tests parse both shapes with the catalog schemas.
 */
export function paymentCapturedEvent(
  payment: PaymentProps,
): PendingEvent<'PaymentCaptured'> | null {
  if (payment.gatewayPaymentId === null || payment.capturedAt === null) return null;
  return pendingEvent('PaymentCaptured', {
    organizationId: payment.organizationId,
    paymentId: payment.id,
    provider: payment.provider,
    providerPaymentId: payment.gatewayPaymentId,
    flow: payment.flow,
    referenceType: payment.referenceType,
    referenceId: payment.referenceId,
    customerId: payment.customerId,
    amount: moneyJson(payment.amount),
    fee: payment.fee === null ? null : moneyJson(payment.fee),
    tax: payment.tax === null ? null : moneyJson(payment.tax),
    method: payment.method ?? 'other',
    capturedAt: payment.capturedAt.toISOString(),
  });
}

export function paymentFailedEvent(payment: PaymentProps): PendingEvent<'PaymentFailed'> {
  return pendingEvent('PaymentFailed', {
    organizationId: payment.organizationId,
    paymentId: payment.id,
    flow: payment.flow,
    referenceType: payment.referenceType,
    referenceId: payment.referenceId,
    reason: payment.failureReason ?? 'payment failed',
    failedAt: (payment.failedAt ?? payment.updatedAt).toISOString(),
  });
}

export function paymentRefundedEvent(
  payment: PaymentProps,
  refund: RefundProps,
  isPartial: boolean,
): PendingEvent<'PaymentRefunded'> {
  return pendingEvent('PaymentRefunded', {
    organizationId: payment.organizationId,
    paymentId: payment.id,
    refundId: refund.id,
    providerRefundId: refund.gatewayRefundId,
    flow: payment.flow,
    referenceType: payment.referenceType,
    referenceId: payment.referenceId,
    customerId: payment.customerId,
    amount: moneyJson(refund.amount),
    isPartial,
    reason: refund.reason,
    refundedAt: (refund.processedAt ?? refund.createdAt).toISOString(),
  });
}
