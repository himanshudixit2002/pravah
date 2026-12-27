import { defineHandler, type EventHandler } from '@pravah/events';
import { ok, type AsyncResult } from '@pravah/kernel';
import { historyDraft } from '../../domain/timeline';
import { type OrdersFulfillmentDeps } from '../deps';
import { orderOf, orgOf, workerMeta } from './shared';

/** `PaymentFailed` for an order: a customer-visible note so they can pay again. */
export function paymentFailedHandler(
  deps: Pick<OrdersFulfillmentDeps, 'orders' | 'clock'>,
): EventHandler<'PaymentFailed'> {
  return defineHandler({
    name: 'orders.onPaymentFailed',
    event: 'PaymentFailed',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      if (p.flow !== 'business_collection' || p.referenceType !== 'order') return ok();
      const found = await deps.orders.findById(orgOf(p.organizationId), orderOf(p.referenceId));
      if (!found.ok) return found;
      if (found.value === null) return ok();
      const meta = workerMeta(deps, event);
      const added = await deps.orders.addHistory(
        found.value,
        historyDraft('payment', meta.actor, meta.now, {
          note: `Payment failed: ${p.reason}`,
          meta: { paymentId: p.paymentId, outcome: 'payment_failed' },
        }),
        meta,
      );
      return added.ok ? ok() : added;
    },
  });
}
