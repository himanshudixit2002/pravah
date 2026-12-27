import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok } from '@pravah/kernel';
import { type ReviewsDeps } from '../deps';

/**
 * ADR-0075: after `MergeCustomers` the survivor carries the losers' history. Reviews reference a
 * customer plainly (they are keyed by reviewer and subject, never by customer), so folding is a
 * repoint of `customer_id`. `customers_merge` already repoints `public.reviews` in the same
 * transaction; this handler makes the in-memory composition behave the same and repairs anything a
 * concurrent post attached to a loser. Idempotent: a second delivery finds nothing to move.
 */
export function foldMergedCustomersHandler(
  deps: Pick<ReviewsDeps, 'reviews'>,
): EventHandler<'CustomerMerged'> {
  return defineHandler({
    name: 'reviews.foldMergedCustomers',
    event: 'CustomerMerged',
    async handle(event) {
      const { organizationId, survivorCustomerId, mergedCustomerIds } = event.payload;
      const losers = mergedCustomerIds
        .filter((id) => id !== survivorCustomerId)
        .map((id) => asId<'CustomerId'>(id));
      if (losers.length === 0) return ok();
      const moved = await deps.reviews.reassignCustomers(
        asId<'OrganizationId'>(organizationId),
        asId<'CustomerId'>(survivorCustomerId),
        losers,
      );
      return moved.ok ? ok() : moved;
    },
  });
}
