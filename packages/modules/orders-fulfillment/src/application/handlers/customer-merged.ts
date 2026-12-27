import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok, type AsyncResult } from '@pravah/kernel';
import { type OrdersFulfillmentDeps } from '../deps';
import { orgOf } from './shared';

/**
 * `CustomerMerged` (ADR-0075): the losers' orders now belong to the survivor. `customers_merge`
 * already repoints `orders.customer_id` in SQL; this handler makes the same fold idempotently for
 * every adapter (and catches orders written by a concurrent checkout in between).
 */
export function customerMergedHandler(
  deps: Pick<OrdersFulfillmentDeps, 'orders'>,
): EventHandler<'CustomerMerged'> {
  return defineHandler({
    name: 'orders.onCustomerMerged',
    event: 'CustomerMerged',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      const losers = p.mergedCustomerIds.filter((id) => id !== p.survivorCustomerId);
      if (losers.length === 0) return ok();
      const moved = await deps.orders.mergeCustomers(
        orgOf(p.organizationId),
        asId<'CustomerId'>(p.survivorCustomerId),
        losers.map((id) => asId<'CustomerId'>(id)),
      );
      return moved.ok ? ok() : moved;
    },
  });
}
