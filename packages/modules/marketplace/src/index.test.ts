import { EventCatalog, EventDispatcher, InMemoryProcessedEventStore } from '@pravah/events';
import { describe, expect, it } from 'vitest';
import { MODULE_NAME, createInMemoryMarketplace, createMarketplaceHandlers } from './index';

describe('marketplace module wiring', () => {
  it('exposes its name and wires every use case and query', () => {
    expect(MODULE_NAME).toBe('marketplace');
    const { module } = createInMemoryMarketplace();
    expect(Object.keys(module.useCases)).toHaveLength(15);
    expect(Object.keys(module.queries)).toHaveLength(22);
    expect(typeof module.followerLookup.findFollowerUserIds).toBe('function');
    expect(typeof module.segmentAudienceLookup.findSegmentUserIds).toBe('function');
  });

  it('registers uniquely named handlers for catalogued events only', () => {
    const { deps } = createInMemoryMarketplace();
    const handlers = createMarketplaceHandlers(deps);
    const names = handlers.map((h) => h.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((n) => n.startsWith('marketplace.'))).toBe(true);
    for (const handler of handlers) expect(Object.keys(EventCatalog)).toContain(handler.event);
    expect(() => new EventDispatcher(handlers, new InMemoryProcessedEventStore())).not.toThrow();
    expect(handlers.map((h) => h.event).sort()).toEqual(
      [
        'BranchCreated',
        'CampaignActivated',
        'CampaignEnded',
        'CampaignPaused',
        'CustomerMerged',
        'OrganizationCreated',
        'OrganizationReactivated',
        'OrganizationSuspended',
        'OrganizationVerified',
        'ProductPublished',
        'ProductUnpublished',
        'ProductUpdated',
        'RatingAggregateChanged',
        'RewardGranted',
        'SubscriptionChanged',
        'VerificationDecided',
        'WinnerAnnounced',
      ].sort(),
    );
  });
});
