import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import {
  compareByEnding,
  compareByTrending,
  type LiveOffer,
  type OfferEndReason,
} from '../../domain/live-offer';
import { type LiveCampaignReadModel, type LiveOfferListOptions } from '../../domain/ports';
import { type CampaignId } from '../../domain/types';
import { GRANT_RETENTION_MS, type InMemoryMarketplaceStore } from './store';

/** Live offers in memory; the directory's `hasLiveOffers` follows every activation and end. */
export class InMemoryLiveCampaignReadModel implements LiveCampaignReadModel {
  constructor(private readonly store: InMemoryMarketplaceStore) {}

  activate(offer: LiveOffer): AsyncResult<void> {
    const previous = this.store.offers.get(offer.campaignId);
    this.store.offers.set(offer.campaignId, {
      ...offer,
      recentGrants: previous?.recentGrants ?? offer.recentGrants,
    });
    this.syncFlag(offer.organizationId);
    return Promise.resolve(ok());
  }

  end(
    organizationId: OrganizationId,
    campaignId: CampaignId,
    reason: OfferEndReason,
    at: Date,
  ): AsyncResult<LiveOffer | null> {
    const offer = this.store.offers.get(campaignId);
    if (offer?.organizationId !== organizationId) return Promise.resolve(ok(null));
    const ended: LiveOffer = { ...offer, isActive: false, endReason: reason, updatedAt: at };
    this.store.offers.set(campaignId, ended);
    this.syncFlag(organizationId);
    return Promise.resolve(ok(ended));
  }

  recordGrant(
    organizationId: OrganizationId,
    campaignId: CampaignId,
    eventId: string,
    at: Date,
  ): AsyncResult<void> {
    if (!this.store.grants.has(eventId)) this.store.grants.set(eventId, { campaignId, at });
    const now = this.store.clock.now();
    for (const [id, grant] of this.store.grants) {
      if (grant.at.getTime() < now.getTime() - GRANT_RETENTION_MS) this.store.grants.delete(id);
    }
    const offer = this.store.offers.get(campaignId);
    if (offer?.organizationId === organizationId) {
      this.store.offers.set(campaignId, {
        ...offer,
        recentGrants: this.store.recentGrantCount(campaignId, now),
      });
    }
    return Promise.resolve(ok());
  }

  find(campaignId: CampaignId): AsyncResult<LiveOffer | null> {
    return Promise.resolve(ok(this.store.offers.get(campaignId) ?? null));
  }

  listLive(now: Date, options: LiveOfferListOptions): AsyncResult<LiveOffer[]> {
    const offers = this.store
      .liveOffers(now)
      .filter(
        (o) => options.organizationId === undefined || o.organizationId === options.organizationId,
      )
      .sort(compareByEnding);
    return Promise.resolve(ok(offers.slice(0, options.limit)));
  }

  trending(now: Date, limit: number): AsyncResult<LiveOffer[]> {
    return Promise.resolve(ok(this.store.liveOffers(now).sort(compareByTrending).slice(0, limit)));
  }

  private syncFlag(organizationId: OrganizationId): void {
    this.store.patchEntry(organizationId, {
      hasLiveOffers: this.store.hasActiveOffers(organizationId),
    });
  }
}
