import { type Clock, type CustomerId, type OrganizationId, type UserId } from '@pravah/kernel';
import { type AnnouncementProps } from '../../domain/announcement';
import { type DirectoryEntry, type PlanFlags } from '../../domain/directory-entry';
import { isLive, TRENDING_WINDOW_MS, type LiveOffer } from '../../domain/live-offer';
import { type RecentSearch } from '../../domain/ports';
import { type PublicProduct } from '../../domain/public-product';
import { EMPTY_RATING, type RatingAggregate, type RatingSnapshot } from '../../domain/rating';
import { type SearchDocument } from '../../domain/search-document';
import { type StorefrontProps } from '../../domain/storefront';
import {
  type AnnouncementId,
  type CampaignId,
  type DocumentKind,
  type ProductId,
  type WinnerId,
} from '../../domain/types';
import { type WinnerTickerEntry } from '../../domain/winner-ticker';

export interface StoredFollow {
  readonly userId: UserId;
  readonly organizationId: OrganizationId;
  readonly followedAt: Date;
}

export interface StoredMessageLogRow {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly userId: UserId;
  readonly announcementId: AnnouncementId;
  readonly segmentId: string;
  readonly sentAt: Date;
}

export interface StoredGrant {
  readonly campaignId: CampaignId;
  readonly at: Date;
}

/** Grant events older than this are forgotten (trending only looks back seven days). */
export const GRANT_RETENTION_MS = 30 * 86_400_000;

export function documentKey(kind: DocumentKind, refId: string): string {
  return `${kind}:${refId}`;
}

export function followKey(userId: string, organizationId: string): string {
  return `${userId}:${organizationId}`;
}

/** A business subject is keyed by its organization, a product by its id. */
export function ratingKey(
  subject: Pick<RatingSnapshot, 'organizationId' | 'subjectType' | 'subjectId'>,
): string {
  return subject.subjectType === 'business'
    ? `business:${subject.organizationId}`
    : `product:${subject.subjectId}`;
}

/**
 * The tables of this context in memory, shared by every in-memory adapter so they keep each other's
 * derived columns in step exactly as the SQL functions do (follower counts, live-offer flags,
 * ratings, document locations).
 */
export class InMemoryMarketplaceStore {
  readonly storefronts = new Map<OrganizationId, StorefrontProps>();
  readonly directory = new Map<OrganizationId, DirectoryEntry>();
  readonly plans = new Map<OrganizationId, PlanFlags>();
  readonly featured = new Set<OrganizationId>();
  readonly products = new Map<ProductId, PublicProduct>();
  readonly documents = new Map<string, SearchDocument>();
  readonly follows = new Map<string, StoredFollow>();
  readonly announcements = new Map<AnnouncementId, AnnouncementProps>();
  readonly messageLog: StoredMessageLogRow[] = [];
  readonly recentSearches = new Map<UserId, RecentSearch[]>();
  readonly offers = new Map<CampaignId, LiveOffer>();
  readonly grants = new Map<string, StoredGrant>();
  readonly winners = new Map<WinnerId, WinnerTickerEntry>();
  readonly ratings = new Map<string, RatingSnapshot>();

  constructor(readonly clock: Clock) {}

  listedEntry(organizationId: string): DirectoryEntry | null {
    const entry = this.directory.get(organizationId as OrganizationId);
    return entry?.isListed ? entry : null;
  }

  followerCount(organizationId: OrganizationId): number {
    let count = 0;
    for (const follow of this.follows.values())
      if (follow.organizationId === organizationId) count += 1;
    return count;
  }

  /** Active campaigns (time windows are checked when reading, as in SQL). */
  hasActiveOffers(organizationId: OrganizationId): boolean {
    return [...this.offers.values()].some((o) => o.organizationId === organizationId && o.isActive);
  }

  liveOffers(now: Date): LiveOffer[] {
    return [...this.offers.values()].filter(
      (o) => isLive(o, now) && this.listedEntry(o.organizationId) !== null,
    );
  }

  recentGrantCount(campaignId: CampaignId, now: Date): number {
    const since = now.getTime() - TRENDING_WINDOW_MS;
    let count = 0;
    for (const grant of this.grants.values()) {
      if (grant.campaignId === campaignId && grant.at.getTime() > since) count += 1;
    }
    return count;
  }

  /** The stored aggregate of a business (empty before reviews announces one). */
  businessRating(organizationId: OrganizationId): RatingAggregate {
    return (
      this.ratings.get(
        ratingKey({ organizationId, subjectType: 'business', subjectId: organizationId }),
      )?.aggregate ?? EMPTY_RATING
    );
  }

  /** The stored aggregate of a product of this organization, or `null` when none was announced. */
  productRating(organizationId: OrganizationId, productId: ProductId): RatingAggregate | null {
    const stored = this.ratings.get(
      ratingKey({ organizationId, subjectType: 'product', subjectId: productId }),
    );
    return stored?.organizationId === organizationId ? stored.aggregate : null;
  }

  /** Writes a derived column onto an existing directory row (no-op without a row). */
  patchEntry(organizationId: OrganizationId, patch: Partial<DirectoryEntry>): void {
    const entry = this.directory.get(organizationId);
    if (entry) this.directory.set(organizationId, { ...entry, ...patch });
  }
}
