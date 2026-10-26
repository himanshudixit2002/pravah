import { InMemoryEventBus, type EventPublisher } from '@pravah/events';
import {
  CryptoIdGenerator,
  systemClock,
  unlimitedEntitlements,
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
  type BusinessProfileSource,
  type CustomerNameLookup,
  type PublishedProductSource,
  type TargetedAudienceSource,
} from '../domain/ports';
import {
  InMemoryAnnouncementRepository,
  InMemoryBusinessProfileSource,
  InMemoryCustomerNameLookup,
  InMemoryDirectoryReadModel,
  InMemoryDirectoryRepository,
  InMemoryFollowRepository,
  InMemoryLiveCampaignReadModel,
  InMemoryMarketplaceStore,
  InMemoryPublicFileUrls,
  InMemoryPublicProductRepository,
  InMemoryPublishedProductSource,
  InMemoryRatingRepository,
  InMemoryRecentSearchRepository,
  InMemorySearchIndex,
  InMemorySitemapSource,
  InMemoryStorefrontRepository,
  InMemoryTargetedAudienceSource,
  InMemoryTargetedMessageLog,
  InMemoryUpcomingDraws,
  InMemoryWalletSummary,
  InMemoryWinnerTicker,
  StaticCategoryTaxonomy,
} from './in-memory';

export interface InMemoryMarketplaceOptions {
  readonly clock?: Clock | undefined;
  readonly ids?: IdGenerator | undefined;
  /** Receives the events use cases publish (tests pass the harness bus). */
  readonly publisher?: EventPublisher | undefined;
  readonly entitlements?: EntitlementService | undefined;
  readonly config?: Partial<MarketplaceConfig> | undefined;
  /** Other contexts' facts; in-memory fakes by default, adapters over their modules when given. */
  readonly profiles?: BusinessProfileSource | undefined;
  readonly productSource?: PublishedProductSource | undefined;
  readonly customerNames?: CustomerNameLookup | undefined;
  readonly audience?: TargetedAudienceSource | undefined;
}

export interface InMemoryMarketplace {
  readonly store: InMemoryMarketplaceStore;
  /** The fakes behind the other contexts' ports, for seeding (only those this factory created). */
  readonly fakes: {
    readonly profiles: InMemoryBusinessProfileSource;
    readonly productSource: InMemoryPublishedProductSource;
    readonly customerNames: InMemoryCustomerNameLookup;
    readonly audience: InMemoryTargetedAudienceSource;
    readonly files: InMemoryPublicFileUrls;
    readonly wallet: InMemoryWalletSummary;
    readonly draws: InMemoryUpcomingDraws;
  };
  readonly deps: MarketplaceDeps;
  readonly module: MarketplaceModule;
}

/** Everything in memory: this package's tests, demos and other modules' tests. */
export function createInMemoryMarketplace(
  options: InMemoryMarketplaceOptions = {},
): InMemoryMarketplace {
  const clock = options.clock ?? systemClock;
  const store = new InMemoryMarketplaceStore(clock);
  const fakes = {
    profiles: new InMemoryBusinessProfileSource(),
    productSource: new InMemoryPublishedProductSource(),
    customerNames: new InMemoryCustomerNameLookup(),
    audience: new InMemoryTargetedAudienceSource(),
    files: new InMemoryPublicFileUrls(),
    wallet: new InMemoryWalletSummary(),
    draws: new InMemoryUpcomingDraws(),
  };
  const directory = new InMemoryDirectoryRepository(store, options.profiles ?? fakes.profiles);
  const deps: MarketplaceDeps = {
    storefronts: new InMemoryStorefrontRepository(store, directory),
    directory,
    directoryRead: new InMemoryDirectoryReadModel(store),
    products: new InMemoryPublicProductRepository(store),
    search: new InMemorySearchIndex(store),
    follows: new InMemoryFollowRepository(store),
    announcements: new InMemoryAnnouncementRepository(store, options.audience ?? fakes.audience),
    messageLog: new InMemoryTargetedMessageLog(store),
    recentSearches: new InMemoryRecentSearchRepository(store),
    liveOffers: new InMemoryLiveCampaignReadModel(store),
    winners: new InMemoryWinnerTicker(store),
    ratings: new InMemoryRatingRepository(store),
    productSource: options.productSource ?? fakes.productSource,
    customerNames: options.customerNames ?? fakes.customerNames,
    files: fakes.files,
    taxonomy: new StaticCategoryTaxonomy(),
    sitemap: new InMemorySitemapSource(store),
    wallet: fakes.wallet,
    draws: fakes.draws,
    publisher: options.publisher ?? new InMemoryEventBus(),
    entitlements: options.entitlements ?? unlimitedEntitlements,
    ids: options.ids ?? new CryptoIdGenerator(),
    clock,
    config: { ...DEFAULT_MARKETPLACE_CONFIG, ...options.config },
  };
  return { store, fakes, deps, module: createMarketplaceModule(deps) };
}
