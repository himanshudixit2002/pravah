import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok, type AsyncResult } from '@pravah/kernel';
import { offerFromActivation, type OfferEndReason } from '../../domain/live-offer';
import { offerDocument } from '../../domain/search-document';
import { type MarketplaceDeps } from '../deps';

type Deps = Pick<MarketplaceDeps, 'liveOffers' | 'search' | 'directory' | 'clock'>;

/** `CampaignActivated` (also sent on resume) → live offer + offer search document. */
export function campaignActivatedHandler(deps: Deps): EventHandler<'CampaignActivated'> {
  return defineHandler({
    name: 'marketplace.campaignActivated',
    event: 'CampaignActivated',
    async handle(event) {
      const campaignId = asId<'CampaignId'>(event.payload.campaignId);
      const previous = await deps.liveOffers.find(campaignId);
      if (!previous.ok) return previous;
      const now = deps.clock.now();
      const offer = offerFromActivation(event.payload, previous.value, now);
      const activated = await deps.liveOffers.activate(offer);
      if (!activated.ok) return activated;
      const business = await deps.directory.findById(offer.organizationId);
      if (!business.ok) return business;
      return deps.search.index(offerDocument(offer, business.value, now));
    },
  });
}

async function endOffer(
  deps: Deps,
  organizationId: string,
  campaignId: string,
  reason: OfferEndReason,
): AsyncResult<void> {
  const ended = await deps.liveOffers.end(
    asId<'OrganizationId'>(organizationId),
    asId<'CampaignId'>(campaignId),
    reason,
    deps.clock.now(),
  );
  if (!ended.ok) return ended;
  return deps.search.remove('offer', campaignId);
}

export function campaignPausedHandler(deps: Deps): EventHandler<'CampaignPaused'> {
  return defineHandler({
    name: 'marketplace.campaignPaused',
    event: 'CampaignPaused',
    handle: (event) =>
      endOffer(deps, event.payload.organizationId, event.payload.campaignId, 'paused'),
  });
}

export function campaignEndedHandler(deps: Deps): EventHandler<'CampaignEnded'> {
  return defineHandler({
    name: 'marketplace.campaignEnded',
    event: 'CampaignEnded',
    handle: (event) =>
      endOffer(deps, event.payload.organizationId, event.payload.campaignId, event.payload.reason),
  });
}

/** Trending offers: each grant counts once (keyed by event id) in a seven-day window. */
export function rewardGrantedHandler(deps: Deps): EventHandler<'RewardGranted'> {
  return defineHandler({
    name: 'marketplace.rewardGranted',
    event: 'RewardGranted',
    async handle(event) {
      const recorded = await deps.liveOffers.recordGrant(
        asId<'OrganizationId'>(event.payload.organizationId),
        asId<'CampaignId'>(event.payload.campaignId),
        event.id,
        new Date(event.occurredAt),
      );
      return recorded.ok ? ok() : recorded;
    },
  });
}
