import { defineHandler, type EventHandler } from '@pravah/events';
import { Money, asId, ok, type AsyncResult } from '@pravah/kernel';
import { type OrdersFulfillmentDeps } from '../deps';
import { orderOf, orgOf, workerMeta } from './shared';

/**
 * `PaymentRefunded` for an order: adds the refund once per refund id and moves the payment status
 * to refunded or partially refunded. A refund seen before its capture fails (and is retried).
 */
export function paymentRefundedHandler(
  deps: Pick<OrdersFulfillmentDeps, 'orders' | 'clock'>,
): EventHandler<'PaymentRefunded'> {
  return defineHandler({
    name: 'orders.onPaymentRefunded',
    event: 'PaymentRefunded',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      if (p.flow !== 'business_collection' || p.referenceType !== 'order') return ok();
      const found = await deps.orders.findById(orgOf(p.organizationId), orderOf(p.referenceId));
      if (!found.ok) return found;
      if (found.value === null) return ok();
      const order = found.value;
      const amount = Money.fromJSON(p.amount);
      const counted = order.recordRefund(amount);
      if (!counted.ok) return counted;
      const saved = await deps.orders.recordRefund(
        order,
        { refundId: asId<'RefundId'>(p.refundId), amount },
        workerMeta(deps, event),
      );
      return saved.ok ? ok() : saved;
    },
  });
}
