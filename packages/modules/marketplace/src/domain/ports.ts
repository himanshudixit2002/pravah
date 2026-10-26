import {
  type AsyncResult,
  type CustomerId,
  type Money,
  type OrganizationId,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import { type Announcement, type AnnouncementStatus } from './announcement';
import { type CategoryNode } from './category-taxonomy';
import { type BusinessProfile, type DirectoryEntry, type PlanFlags } from './directory-entry';
import { type DirectoryFilters } from './directory-query';
import { type GeoPoint } from './geo';
import { type LiveOffer, type OfferEndReason } from './live-offer';
import { type Holiday } from './opening-hours';
import { type PublicProduct, type PublishedProductSnapshot } from './public-product';
import { type RatingAggregate, type RatingSnapshot } from './rating';
import { type SearchDocument } from './search-document';
import { type Storefront } from './storefront';
import {
  type DeliveryOptions,
  type HeroSettings,
  type SeoSettings,
  type ServiceArea,
} from './storefront-settings';
import { type AudienceCandidate } from './targeted-message';
import {
  type AnnouncementId,
  type CampaignId,
  type DirectorySort,
  type DocumentKind,
  type FileId,
  type ProductId,
  type SegmentId,
} from './types';
import { type WinnerTickerEntry } from './winner-ticker';

// ---------------------------------------------------------------------------------------------------
// Storefronts and the directory
// ---------------------------------------------------------------------------------------------------

/** Storefront settings shown to anyone (the private `storefronts` row never leaves the tenant). */
export interface PublicStorefrontSettings {
  readonly hero: HeroSettings;
  readonly story: string | null;
  readonly galleryFileIds: readonly FileId[];
  readonly holidays: readonly Holiday[];
  readonly serviceAreas: readonly ServiceArea[];
  readonly delivery: DeliveryOptions;
  readonly seo: SeoSettings;
}

export interface PublicStorefront {
  readonly business: DirectoryEntry;
  readonly settings: PublicStorefrontSettings;
  readonly rating: RatingAggregate;
}

export interface StorefrontRepository {
  /** `null` until the business saves its storefront the first time. */
  find(organizationId: OrganizationId): AsyncResult<Storefront | null>;
  /**
   * Inserts (`expectedVersion` 0) or updates under optimistic concurrency and refreshes the
   * directory row in the same unit of work, with the plan flags the use case just read.
   */
  save(storefront: Storefront, expectedVersion: number, plan: PlanFlags): AsyncResult<Storefront>;
  /** Public page data; `null` when the business is not listed. */
  findPublic(slug: string): AsyncResult<PublicStorefront | null>;
}

export interface RefreshOptions {
  /** Plan flags from the `EntitlementService`; omitted keeps the stored ones. */
  readonly plan?: PlanFlags | undefined;
  /** A verification decision the organization row may not show yet. */
  readonly verified?: boolean | undefined;
}

/** Worker-side writes of the directory. */
export interface DirectoryRepository {
  /** Rebuilds one row from organizations, branches and the storefront; `null` when the organization is gone. */
  refresh(
    organizationId: OrganizationId,
    options?: RefreshOptions,
  ): AsyncResult<DirectoryEntry | null>;
  /** Refreshes rows whose sources changed since their last refresh; returns how many. */
  refreshStale(limit: number): AsyncResult<number>;
  /** Platform curation. */
  setFeatured(
    organizationId: OrganizationId,
    featured: boolean,
  ): AsyncResult<DirectoryEntry | null>;
  /** Listed or not (workers and the owner's own views). */
  findById(organizationId: OrganizationId): AsyncResult<DirectoryEntry | null>;
}

export interface DirectoryQuery {
  readonly filters: DirectoryFilters;
  readonly sort: DirectorySort;
  readonly page: PageRequest;
}

export interface DirectoryHit {
  readonly entry: DirectoryEntry;
  readonly distanceKm: number | null;
}

export interface MapPoint {
  readonly organizationId: OrganizationId;
  readonly slug: string;
  readonly displayName: string;
  readonly primaryCategory: string | null;
  readonly location: GeoPoint;
  readonly isVerified: boolean;
  readonly hasLiveOffers: boolean;
}

/** Public reads of the directory: listed businesses only. */
export interface DirectoryReadModel {
  list(query: DirectoryQuery): AsyncResult<Page<DirectoryHit>>;
  mapPoints(filters: DirectoryFilters, limit: number): AsyncResult<MapPoint[]>;
  findBySlug(slug: string): AsyncResult<DirectoryEntry | null>;
  /** In the order of `ids`; unknown or unlisted ids are skipped. */
  findByIds(ids: readonly OrganizationId[]): AsyncResult<DirectoryEntry[]>;
  /**
   * Distinct listed businesses per group: each group key maps to the category keys it covers (a
   * category and its descendants), and a business carrying several of them counts once.
   */
  categoryCounts(
    groups: ReadonlyMap<string, readonly string[]>,
  ): AsyncResult<ReadonlyMap<string, number>>;
}

// ---------------------------------------------------------------------------------------------------
// Public products and search
// ---------------------------------------------------------------------------------------------------

export interface BusinessProduct {
  readonly business: DirectoryEntry;
  readonly product: PublicProduct;
}

export interface PublicProductRepository {
  /** Insert or replace the catalog facts; stored ratings are kept (reviews own them). */
  upsert(product: PublicProduct): AsyncResult<void>;
  remove(organizationId: OrganizationId, productId: ProductId): AsyncResult<void>;
  find(organizationId: OrganizationId, productId: ProductId): AsyncResult<PublicProduct | null>;
  /** Listed businesses only. */
  findBySlug(businessSlug: string, productSlug: string): AsyncResult<BusinessProduct | null>;
  /** Featured first, then newest; keyset paged. */
  listForBusiness(
    organizationId: OrganizationId,
    page: PageRequest,
  ): AsyncResult<Page<PublicProduct>>;
  /** Products of listed businesses in any of the categories, featured first then newest. */
  listByCategory(categoryKeys: readonly string[], limit: number): AsyncResult<PublicProduct[]>;
}

export interface SearchRequest {
  /** `null` lists without text matching (directory and category pages). */
  readonly query: string | null;
  /** Empty means every kind. */
  readonly kinds: readonly DocumentKind[];
  readonly filters: DirectoryFilters;
  readonly sort: DirectorySort;
  readonly page: PageRequest;
}

export interface SearchHit {
  readonly document: SearchDocument;
  readonly businessSlug: string;
  readonly businessName: string;
  /** 0..1; 0 when the request had no query. */
  readonly score: number;
  readonly distanceKm: number | null;
}

export interface Suggestion {
  readonly kind: DocumentKind;
  readonly refId: string;
  readonly organizationId: OrganizationId;
  readonly title: string;
  readonly businessSlug: string;
  readonly slug: string;
}

/**
 * ADR-0014: one index for businesses, products and offers. `PostgresSearchIndex` (tsvector +
 * pg_trgm through `marketplace_search` / `marketplace_suggest`) in production,
 * `InMemorySearchIndex` in tests; a dedicated engine can replace either without touching callers.
 */
export interface SearchIndex {
  index(document: SearchDocument): AsyncResult<void>;
  remove(kind: DocumentKind, refId: string): AsyncResult<void>;
  search(request: SearchRequest): AsyncResult<Page<SearchHit>>;
  suggest(prefix: string, limit: number): AsyncResult<Suggestion[]>;
}

// ---------------------------------------------------------------------------------------------------
// Follows, announcements, targeted messages, recent searches
// ---------------------------------------------------------------------------------------------------

export interface FollowedBusiness {
  readonly organizationId: OrganizationId;
  readonly followedAt: Date;
}

export interface FollowRepository {
  /** `true` when the follow is new; `MARKETPLACE_BUSINESS_NOT_FOUND` for unlisted businesses. */
  follow(userId: UserId, organizationId: OrganizationId, at: Date): AsyncResult<boolean>;
  /** `true` when a follow was removed. */
  unfollow(userId: UserId, organizationId: OrganizationId): AsyncResult<boolean>;
  isFollowing(userId: UserId, organizationId: OrganizationId): AsyncResult<boolean>;
  /** Newest first, keyset paged. */
  listForUser(userId: UserId, page: PageRequest): AsyncResult<Page<FollowedBusiness>>;
  /** Worker side: every follower of a business (the notifications `FollowerLookup`). */
  followerUserIds(organizationId: OrganizationId): AsyncResult<UserId[]>;
}

/** A published follower announcement as anyone may see it. */
export interface PublicAnnouncement {
  readonly id: AnnouncementId;
  readonly organizationId: OrganizationId;
  readonly businessSlug: string;
  readonly businessName: string;
  readonly businessLogoFileId: FileId | null;
  readonly title: string;
  readonly body: string;
  readonly mediaFileIds: readonly FileId[];
  readonly publishedAt: Date;
}

export interface AnnouncementListOptions {
  readonly status?: AnnouncementStatus | undefined;
  readonly page: PageRequest;
}

export interface AnnouncementRepository {
  insert(announcement: Announcement): AsyncResult<Announcement>;
  /** Content edits, schedule and unschedule; optimistic concurrency on `version`. */
  save(announcement: Announcement): AsyncResult<Announcement>;
  findById(organizationId: OrganizationId, id: AnnouncementId): AsyncResult<Announcement | null>;
  /** Newest first, keyset paged. */
  list(
    organizationId: OrganizationId,
    options: AnnouncementListOptions,
  ): AsyncResult<Page<Announcement>>;
  /**
   * The publish unit of work: state check, segment cooldown, consent and frequency cap, the
   * message log, the delivery summary and `AnnouncementPublished`, all or nothing.
   */
  publish(announcement: Announcement): AsyncResult<Announcement>;
  /** Scheduled and due, oldest first (the publishing job). */
  listDue(now: Date, limit: number): AsyncResult<Announcement[]>;
  /** Published follower announcements of a listed business, newest first. */
  listPublic(
    organizationId: OrganizationId,
    page: PageRequest,
  ): AsyncResult<Page<PublicAnnouncement>>;
  /** Published follower announcements of the businesses a user follows, newest first. */
  feedForUser(userId: UserId, page: PageRequest): AsyncResult<Page<PublicAnnouncement>>;
}

/** Segment members with consent and account facts (in-memory unit of work; SQL reads them itself). */
export interface TargetedAudienceSource {
  /** `null` when the segment does not exist in the organization. */
  candidates(
    organizationId: OrganizationId,
    segmentId: SegmentId,
  ): AsyncResult<AudienceCandidate[] | null>;
}

/** The record of who received targeted messages (frequency caps, notifications audience). */
export interface TargetedMessageLog {
  /** Accounts that received the latest published message to the segment (ADR-0126). */
  latestRecipients(organizationId: OrganizationId, segmentId: string): AsyncResult<UserId[]>;
  /** ADR-0075: moves the losers' rows to the survivor; returns how many rows moved. */
  fold(
    organizationId: OrganizationId,
    survivor: CustomerId,
    losers: readonly CustomerId[],
  ): AsyncResult<number>;
}

export interface RecentSearch {
  readonly query: string;
  readonly searchedAt: Date;
}

export interface RecentSearchRepository {
  /** Upserts by normalised query and keeps the newest ten. */
  record(userId: UserId, query: string, at: Date): AsyncResult<void>;
  list(userId: UserId, limit: number): AsyncResult<RecentSearch[]>;
  clear(userId: UserId): AsyncResult<void>;
}

// ---------------------------------------------------------------------------------------------------
// Read models fed by other contexts' events
// ---------------------------------------------------------------------------------------------------

export interface LiveOfferListOptions {
  readonly organizationId?: OrganizationId | undefined;
  readonly limit: number;
}

/** Campaigns mirrored from rewards events, plus trending counts from reward grants. */
export interface LiveCampaignReadModel {
  /** Upserts the offer as active and flags the business as having live offers. */
  activate(offer: LiveOffer): AsyncResult<void>;
  /** Deactivates; `null` when the campaign was never mirrored. */
  end(
    organizationId: OrganizationId,
    campaignId: CampaignId,
    reason: OfferEndReason,
    at: Date,
  ): AsyncResult<LiveOffer | null>;
  /** Idempotent per event id; refreshes the trending count of the campaign. */
  recordGrant(
    organizationId: OrganizationId,
    campaignId: CampaignId,
    eventId: string,
    at: Date,
  ): AsyncResult<void>;
  find(campaignId: CampaignId): AsyncResult<LiveOffer | null>;
  /** Live now, listed businesses only, soonest ending first. */
  listLive(now: Date, options: LiveOfferListOptions): AsyncResult<LiveOffer[]>;
  /** Live now, most reward grants in the last seven days first. */
  trending(now: Date, limit: number): AsyncResult<LiveOffer[]>;
}

export interface WinnerTickerReadModel {
  /** Idempotent per winner id. */
  record(entry: WinnerTickerEntry): AsyncResult<void>;
  /** Newest first, listed businesses only. */
  recent(options: {
    readonly organizationId?: OrganizationId | undefined;
    readonly limit: number;
  }): AsyncResult<WinnerTickerEntry[]>;
}

/** Rating aggregates as reviews announces them; per subject, the newest announcement wins. */
export interface RatingRepository {
  /**
   * Stores the aggregate unless a newer one is stored (`supersedes`) and copies it onto the
   * directory row (business) or the product's public copy, also one published later. A product of
   * another organization is ignored.
   */
  apply(snapshot: RatingSnapshot): AsyncResult<void>;
  businessRating(organizationId: OrganizationId): AsyncResult<RatingAggregate>;
}

// ---------------------------------------------------------------------------------------------------
// Sources owned by other contexts (adapters wrap their public APIs)
// ---------------------------------------------------------------------------------------------------

/** organizations: the profile and branches a directory row is built from (in-memory refresh). */
export interface BusinessProfileSource {
  get(organizationId: OrganizationId): AsyncResult<BusinessProfile | null>;
}

/** catalog: the current facts of one product; `null` when it no longer exists. */
export interface PublishedProductSource {
  get(
    organizationId: OrganizationId,
    productId: ProductId,
  ): AsyncResult<PublishedProductSnapshot | null>;
}

/** customers: a display name to mask for the winners ticker. */
export interface CustomerNameLookup {
  displayName(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<string | null>;
}

/** files: absolute public URLs of public files; private or unknown ids are left out. */
export interface PublicFileUrls {
  resolve(fileIds: readonly string[]): AsyncResult<ReadonlyMap<string, string>>;
}

export interface CategoryTaxonomy {
  list(): AsyncResult<readonly CategoryNode[]>;
}

export interface SitemapRow {
  readonly businessSlug: string;
  readonly slug: string;
  readonly updatedAt: Date;
}

export type SitemapKind = 'businesses' | 'products' | 'offers';

/** Rows behind the dynamic sitemap, keyset paged by `(updatedAt desc, slug)`. */
export interface SitemapSource {
  rows(kind: SitemapKind, now: Date, page: PageRequest): AsyncResult<Page<SitemapRow>>;
}

export interface ExpiringVoucher {
  readonly voucherId: string;
  readonly organizationId: OrganizationId;
  readonly businessName: string;
  readonly title: string;
  readonly value: Money | null;
  readonly expiresAt: Date;
}

export interface UpcomingDraw {
  readonly drawId: string;
  readonly organizationId: OrganizationId;
  readonly businessName: string;
  readonly name: string;
  readonly scheduledAt: Date;
  readonly entries: number;
}

/** rewards answers this for the home page's personal section. */
export interface WalletSummaryPort {
  expiringVouchers(userId: UserId, now: Date, limit: number): AsyncResult<ExpiringVoucher[]>;
}

/** engagement answers this for the home page's personal section. */
export interface UpcomingDrawsPort {
  upcomingDraws(userId: UserId, now: Date, limit: number): AsyncResult<UpcomingDraw[]>;
}
