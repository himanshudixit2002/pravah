import { type EventPublisher } from '@pravah/events';
import {
  CryptoIdGenerator,
  systemClock,
  type Clock,
  type EntitlementService,
  type IdGenerator,
} from '@pravah/kernel';
import {
  DEFAULT_MARKETPLACE_CONFIG,
  type MarketplaceConfig,
  type MarketplaceDeps,
} from '../application/deps';
import { createMarketplaceModule, type MarketplaceModule } from '../application/module';
import {
  type CategoryTaxonomy,
  type CustomerNameLookup,
  type PublicFileUrls,
  type PublishedProductSource,
  type UpcomingDrawsPort,
  type WalletSummaryPort,
} from '../domain/ports';
import { InMemoryUpcomingDraws, InMemoryWalletSummary, StaticCategoryTaxonomy } from './in-memory';
import {
  PostgresSearchIndex,
  SupabaseAnnouncementRepository,
  SupabaseDirectoryReadModel,
  SupabaseDirectoryRepository,
  SupabaseFollowRepository,
  SupabaseLiveCampaignReadModel,
  SupabasePublicProductRepository,
  SupabaseRatingRepository,
  SupabaseRecentSearchRepository,
  SupabaseSitemapSource,
  SupabaseStorefrontRepository,
  SupabaseTargetedMessageLog,
  SupabaseWinnerTicker,
  outboxAppendedBySql,
  type MarketplaceClient,
} from './supabase';

export { createMarketplaceModule, type MarketplaceModule } from '../application/module';
export {
  createInMemoryMarketplace,
  type InMemoryMarketplace,
  type InMemoryMarketplaceOptions,
} from './in-memory-factory';

export interface SupabaseMarketplaceOptions {
  /**
   * The caller's supabase-js client (or any `MarketplaceClientLike`): the anon or user session for
   * public pages and member actions, the service role in the event worker and jobs.
   */
  readonly client: MarketplaceClient;
  readonly entitlements: EntitlementService;
  /** catalog's facts for the product handlers: `CatalogPublishedProductSource` over its repositories. */
  readonly productSource: PublishedProductSource;
  /** customers' names for the winners ticker: `CustomersNameLookup`. */
  readonly customerNames: CustomerNameLookup;
  /** files' public URLs for JSON-LD and share images: `FilesPublicUrls`. */
  readonly files: PublicFileUrls;
  /** rewards and engagement answer the personal home sections; in-memory (empty) until wired. */
  readonly wallet?: WalletSummaryPort | undefined;
  readonly draws?: UpcomingDrawsPort | undefined;
  /** platform-admin's editable taxonomy; the ADR-0001 launch list by default. */
  readonly taxonomy?: CategoryTaxonomy | undefined;
  readonly clock?: Clock | undefined;
  readonly ids?: IdGenerator | undefined;
  /** Defaults to `outboxAppendedBySql`: the SQL functions already appended the events. */
  readonly publisher?: EventPublisher | undefined;
  readonly config?: Partial<MarketplaceConfig> | undefined;
}

/** Dependencies backed by Supabase. */
export function createSupabaseMarketplaceDeps(
  options: SupabaseMarketplaceOptions,
): MarketplaceDeps {
  const client = options.client;
  return {
    storefronts: new SupabaseStorefrontRepository(client),
    directory: new SupabaseDirectoryRepository(client),
    directoryRead: new SupabaseDirectoryReadModel(client),
    products: new SupabasePublicProductRepository(client),
    search: new PostgresSearchIndex(client),
    follows: new SupabaseFollowRepository(client),
    announcements: new SupabaseAnnouncementRepository(client),
    messageLog: new SupabaseTargetedMessageLog(client),
    recentSearches: new SupabaseRecentSearchRepository(client),
    liveOffers: new SupabaseLiveCampaignReadModel(client),
    winners: new SupabaseWinnerTicker(client),
    ratings: new SupabaseRatingRepository(client),
    productSource: options.productSource,
    customerNames: options.customerNames,
    files: options.files,
    taxonomy: options.taxonomy ?? new StaticCategoryTaxonomy(),
    sitemap: new SupabaseSitemapSource(client),
    wallet: options.wallet ?? new InMemoryWalletSummary(),
    draws: options.draws ?? new InMemoryUpcomingDraws(),
    publisher: options.publisher ?? outboxAppendedBySql,
    entitlements: options.entitlements,
    ids: options.ids ?? new CryptoIdGenerator(),
    clock: options.clock ?? systemClock,
    config: { ...DEFAULT_MARKETPLACE_CONFIG, ...options.config },
  };
}

/** Supabase adapters plus the module in one call, for app composition roots and the worker. */
export function createSupabaseMarketplace(options: SupabaseMarketplaceOptions): {
  readonly deps: MarketplaceDeps;
  readonly module: MarketplaceModule;
} {
  const deps = createSupabaseMarketplaceDeps(options);
  return { deps, module: createMarketplaceModule(deps) };
}
