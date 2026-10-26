import { defineHandler, type EventHandler } from '@pravah/events';
import { asId } from '@pravah/kernel';
import { tickerEntry } from '../../domain/winner-ticker';
import { type MarketplaceDeps } from '../deps';

type Deps = Pick<MarketplaceDeps, 'customerNames' | 'winners'>;

/**
 * `WinnerAnnounced` → recent-winners ticker. The customer's name is read once and masked
 * ("Rahul S.") before anything is stored; the ticker never holds the customer id or full name.
 */
export function winnerAnnouncedHandler(deps: Deps): EventHandler<'WinnerAnnounced'> {
  return defineHandler({
    name: 'marketplace.winnerAnnounced',
    event: 'WinnerAnnounced',
    async handle(event) {
      const name = await deps.customerNames.displayName(
        asId<'OrganizationId'>(event.payload.organizationId),
        asId<'CustomerId'>(event.payload.customerId),
      );
      if (!name.ok) return name;
      return deps.winners.record(
        tickerEntry(event.payload, name.value, new Date(event.occurredAt)),
      );
    },
  });
}
