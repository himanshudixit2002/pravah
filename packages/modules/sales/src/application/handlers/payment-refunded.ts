import { defineHandler, type EventHandler } from '@pravah/events';
import { Money, asId, ok, type AsyncResult } from '@pravah/kernel';
import { type SalesDeps } from '../deps';
import { workerMeta } from '../support';

/**
 * A gateway refund lowers the matching payment and what the invoice counts as paid (once per
 * refund id); the invoice can move back from paid. Accounting books the refund from the same
 * event, so sales publishes nothing. A refund of a payment sales never recorded is ignored.
 */
export function paymentRefundedHandler(
  deps: Pick<SalesDeps, 'payments' | 'clock' | 'logger'>,
): EventHandler<'PaymentRefunded'> {
  return defineHandler({
    name: 'sales.onPaymentRefunded',
    event: 'PaymentRefunded',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      if (p.flow !== 'business_collection') return ok();
      if (p.referenceType !== 'invoice' && p.referenceType !== 'order') return ok();
      const refunded = await deps.payments.recordRefund(
        {
          organizationId: asId<'OrganizationId'>(p.organizationId),
          gatewayPaymentId: p.paymentId,
          refundId: p.refundId,
          amount: Money.fromJSON(p.amount),
          reason: p.reason,
          at: new Date(p.refundedAt),
        },
        workerMeta(deps.clock, event.correlationId),
      );
      if (!refunded.ok) return refunded;
      if (refunded.value === null) {
        deps.logger.info('sales.payment_refunded.no_payment', { paymentId: p.paymentId });
      }
      return ok();
    },
  });
}
