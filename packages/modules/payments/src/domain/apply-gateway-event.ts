import { type DomainError, type Result } from '@pravah/kernel';
import { type PaymentScopedEvent } from './gateway-event';
import { type RefundId } from './ids';
import { PRAVAH_NOTES, readNote } from './notes';
import { type Payment, type PaymentTransition } from './payment';

/**
 * Applies one payment-scoped gateway event to the payment it belongs to. The in-memory store calls
 * this; `app.payments_apply_payment_event` in the migration implements the same rules in SQL.
 */
export function applyPaymentEvent(
  payment: Payment,
  event: PaymentScopedEvent,
  newRefundId: () => RefundId,
): Result<PaymentTransition, DomainError> {
  switch (event.kind) {
    case 'payment.authorized':
      return payment.authorize({
        gatewayPaymentId: event.gatewayPaymentId,
        method: event.method,
        at: event.at,
      });
    case 'payment.captured':
      return payment.capture({
        gatewayPaymentId: event.gatewayPaymentId,
        amount: event.amount,
        fee: event.fee,
        tax: event.tax,
        method: event.method,
        at: event.at,
      });
    case 'payment.failed':
      return payment.fail({
        gatewayPaymentId: event.gatewayPaymentId,
        reason: event.reason,
        at: event.at,
      });
    case 'refund.created':
    case 'refund.processed':
    case 'refund.failed': {
      const ours = readNote(event.notes, PRAVAH_NOTES.refundId);
      return payment.settleRefund({
        refundId: ours === null ? null : (ours as RefundId),
        gatewayRefundId: event.gatewayRefundId,
        amount: event.amount,
        outcome:
          event.kind === 'refund.processed'
            ? 'processed'
            : event.kind === 'refund.failed'
              ? 'failed'
              : 'pending',
        failureReason: event.kind === 'refund.failed' ? event.reason : null,
        reason: event.kind === 'refund.failed' ? null : event.reason,
        at: event.at,
        newRefundId: newRefundId(),
      });
    }
  }
}

/** How a payment-scoped event finds its payment, most specific first. */
export interface PaymentLookupKeys {
  readonly gatewayPaymentId: string;
  readonly gatewayOrderId: string | null;
  readonly paymentId: string | null;
}

export function lookupKeys(event: PaymentScopedEvent): PaymentLookupKeys {
  return {
    gatewayPaymentId: event.gatewayPaymentId,
    gatewayOrderId: 'gatewayOrderId' in event ? event.gatewayOrderId : null,
    paymentId: readNote(event.notes, PRAVAH_NOTES.paymentId),
  };
}
