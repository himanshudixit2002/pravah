import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok } from '@pravah/kernel';
import { type MarketplaceDeps } from '../deps';

type Deps = Pick<MarketplaceDeps, 'messageLog'>;

/**
 * ADR-0075: `targeted_message_log` is keyed by (announcement, customer), so a merge cannot repoint
 * it blindly; the losers' rows move to the survivor here (duplicates of one announcement collapse),
 * and the survivor's weekly cap then counts the merged history.
 */
export function customerMergedHandler(deps: Deps): EventHandler<'CustomerMerged'> {
  return defineHandler({
    name: 'marketplace.customerMerged',
    event: 'CustomerMerged',
    async handle(event) {
      const folded = await deps.messageLog.fold(
        asId<'OrganizationId'>(event.payload.organizationId),
        asId<'CustomerId'>(event.payload.survivorCustomerId),
        event.payload.mergedCustomerIds.map((id) => asId<'CustomerId'>(id)),
      );
      return folded.ok ? ok() : folded;
    },
  });
}
