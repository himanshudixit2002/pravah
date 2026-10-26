import { type EventPublisher } from '@pravah/events';
import { type Clock, type EntitlementService, type IdGenerator } from '@pravah/kernel';
import {
  type AnnouncementRepository,
  type CategoryTaxonomy,
  type CustomerNameLookup,
  type DirectoryReadModel,
  type DirectoryRepository,
  type FollowRepository,
  type LiveCampaignReadModel,
  type PublicFileUrls,
  type PublicProductRepository,
  type PublishedProductSource,
  type RatingRepository,
  type RecentSearchRepository,
  type SearchIndex,
  type SitemapSource,
  type StorefrontRepository,
  type TargetedMessageLog,
  type UpcomingDrawsPort,
  type WalletSummaryPort,
  type WinnerTickerReadModel,
} from '../domain/ports';

export interface MarketplaceConfig {
  /** Absolute origin of the public web app: JSON-LD, sitemaps and share images need absolute URLs. */
  readonly siteUrl: string;
  /** Cards per home-page section. */
  readonly homeSectionSize: number;
  /** "Nearby businesses" radius. */
  readonly nearbyRadiusKm: number;
  readonly storefrontProductCount: number;
  readonly storefrontAnnouncementCount: number;
}

export const DEFAULT_MARKETPLACE_CONFIG: MarketplaceConfig = {
  siteUrl: 'http://localhost:3000',
  homeSectionSize: 8,
  nearbyRadiusKm: 10,
  storefrontProductCount: 12,
  storefrontAnnouncementCount: 5,
};

/**
 * Everything the use cases, queries and handlers of this context need. Composition roots build it
 * once with the in-memory or the Supabase adapters; each class declares its subset with `Pick`.
 *
 * `publisher`: every event-producing Supabase write is a SQL function that appends to the outbox in
 * its own transaction, so the Supabase composition injects `outboxAppendedBySql` (a documented
 * no-op); tests and demos inject the `InMemoryEventBus`.
 */
export interface MarketplaceDeps {
  readonly storefronts: StorefrontRepository;
  readonly directory: DirectoryRepository;
  readonly directoryRead: DirectoryReadModel;
  readonly products: PublicProductRepository;
  readonly search: SearchIndex;
  readonly follows: FollowRepository;
  readonly announcements: AnnouncementRepository;
  readonly messageLog: TargetedMessageLog;
  readonly recentSearches: RecentSearchRepository;
  readonly liveOffers: LiveCampaignReadModel;
  readonly winners: WinnerTickerReadModel;
  readonly ratings: RatingRepository;
  readonly productSource: PublishedProductSource;
  readonly customerNames: CustomerNameLookup;
  readonly files: PublicFileUrls;
  readonly taxonomy: CategoryTaxonomy;
  readonly sitemap: SitemapSource;
  readonly wallet: WalletSummaryPort;
  readonly draws: UpcomingDrawsPort;
  readonly publisher: EventPublisher;
  readonly entitlements: EntitlementService;
  readonly ids: IdGenerator;
  /** Event handlers have no actor context; they read time from here. */
  readonly clock: Clock;
  readonly config: MarketplaceConfig;
}
