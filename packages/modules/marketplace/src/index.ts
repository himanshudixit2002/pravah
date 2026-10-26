/**
 * @pravah/marketplace public API. Other modules import only from this file.
 *
 * Storefront settings, the public business directory, public product copies, the search index
 * (tsvector + pg_trgm behind `SearchIndex`, ADR-0014), live offers and recent winners mirrored from
 * rewards and engagement, rating aggregates, follows and the followers feed, announcements and
 * targeted messages (consent + weekly cap, ADR-0126), recent searches, home feed, category pages and
 * SEO data (JSON-LD, sitemap, Open Graph). Anonymous reads touch public read models only (ADR-0125).
 */
export const MODULE_NAME = 'marketplace' as const;

// Domain: vocabulary, errors, state machines
export {
  AUDIENCES,
  DEFAULT_THEME_PRESET,
  DIRECTORY_SORTS,
  DOCUMENT_KINDS,
  MARKETPLACE_LIMITS,
  ORDERING_MODES,
  SERVICE_AREA_KINDS,
  SOCIAL_PLATFORMS,
  THEME_PRESETS,
  WEEKDAYS,
  type AnnouncementId,
  type Audience,
  type CampaignId,
  type DirectorySort,
  type DocumentKind,
  type DrawId,
  type FileId,
  type OrderingMode,
  type ProductId,
  type ReviewId,
  type SegmentId,
  type ServiceAreaKind,
  type SocialPlatform,
  type ThemePreset,
  type Weekday,
  type WinnerId,
} from './domain/types';
export { MarketplaceErrors, type MarketplaceErrorCode } from './domain/errors';
export {
  defineStateMachine,
  type StateMachine,
  type TransitionTable,
} from './domain/state-machine';
export { type PendingEvent } from './domain/pending-event';

// Domain: storefront, hours, geo, names, ratings
export {
  Storefront,
  defaultStorefrontSettings,
  holidayDates,
  validateStorefrontSettings,
  type StorefrontPatch,
  type StorefrontProps,
  type StorefrontSettings,
} from './domain/storefront';
export {
  DEFAULT_CONTACT,
  EMPTY_HERO,
  EMPTY_SEO,
  defaultDelivery,
  type ContactSettings,
  type DeliveryOptions,
  type HeroSettings,
  type SeoSettings,
  type ServiceArea,
  type SocialLinks,
} from './domain/storefront-settings';
export {
  CLOSE_TIME_PATTERN,
  EMPTY_HOURS,
  OPEN_TIME_PATTERN,
  hasAnyHours,
  isOpenAt,
  isOvernight,
  openingStatus,
  validateHolidays,
  validateTimezone,
  validateWeeklyHours,
  type Holiday,
  type OpeningStatus,
  type TimeRange,
  type WeeklyHours,
} from './domain/opening-hours';
export { isValidTimezone, localDateTime, type LocalDateTime } from './domain/local-time';
export {
  EARTH_RADIUS_KM,
  haversineKm,
  pointOrNull,
  roundKm,
  validateGeoPoint,
  type GeoPoint,
} from './domain/geo';
export { MASKED_NAME_FALLBACK, maskName } from './domain/name-masker';
export {
  EMPTY_RATING,
  RATING_VALUES,
  aggregateOf,
  averageOf,
  averageText,
  isRatingValue,
  recomputeRating,
  supersedes,
  type RatingAggregate,
  type RatingHistogram,
  type RatingSnapshot,
  type RatingSubjectType,
  type RatingValue,
} from './domain/rating';

// Domain: directory, search, products, offers, winners, announcements, targeted messages
export {
  NO_PLAN_FLAGS,
  activeBranches,
  buildDirectoryEntry,
  effectiveTheme,
  isListed,
  mergeContact,
  mergeSocial,
  type BusinessLocation,
  type BusinessProfile,
  type DirectoryEntry,
  type DirectoryInputs,
  type OrganizationStatus,
  type PlanFlags,
  type ProfileAddress,
  type ProfileBranch,
  type ProfileContact,
} from './domain/directory-entry';
export {
  NO_FILTERS,
  compareByKey,
  decodeKeysetCursor,
  distanceFrom,
  encodeKeysetCursor,
  isAfterCursor,
  isAscending,
  matchesFilters,
  resolveSort,
  sortKeyOf,
  type DirectoryFilters,
  type KeysetCursor,
  type NearFilter,
  type SortKey,
} from './domain/directory-query';
export {
  businessDocument,
  documentPath,
  offerDocument,
  productDocument,
  type SearchDocument,
} from './domain/search-document';
export {
  FUZZY_THRESHOLD,
  bigrams,
  diceSimilarity,
  normalizeText,
  roundScore,
  scoreText,
  suggestionRank,
  tokenize,
} from './domain/search-text';
export {
  priceVariant,
  toPublicProduct,
  type PublicProduct,
  type PublishedProductSnapshot,
  type PublishedVariant,
} from './domain/public-product';
export {
  OFFER_END_REASONS,
  TRENDING_WINDOW_MS,
  compareByEnding,
  compareByTrending,
  isLive,
  offerFromActivation,
  summarizeTemplate,
  type CampaignActivation,
  type LiveOffer,
  type OfferEndReason,
} from './domain/live-offer';
export { compareNewestFirst, tickerEntry, type WinnerTickerEntry } from './domain/winner-ticker';
export {
  ANNOUNCEMENT_STATUSES,
  Announcement,
  announcementStatusMachine,
  isDue,
  isPublic,
  type AnnouncementContentPatch,
  type AnnouncementEvent,
  type AnnouncementProps,
  type AnnouncementStatus,
  type DeliverySummary,
  type NewAnnouncement,
} from './domain/announcement';
export {
  SEGMENT_COOLDOWN_MS,
  TARGETED_MESSAGE_WEEKLY_CAP,
  TARGETED_MESSAGE_WINDOW_MS,
  capWindowStart,
  checkSegmentCooldown,
  followerSummary,
  selectRecipients,
  type AudienceCandidate,
  type Recipient,
  type RecipientSelection,
} from './domain/targeted-message';
export {
  LAUNCH_CATEGORIES,
  categoryTrail,
  childrenOf,
  expandCategory,
  findCategory,
  type CategoryNode,
} from './domain/category-taxonomy';

// Domain: SEO data (pure builders)
export {
  OFFER_AVAILABILITY,
  SCHEMA_CONTEXT,
  absoluteUrl,
  breadcrumbListJsonLd,
  businessTypeFor,
  localBusinessJsonLd,
  offerJsonLd,
  openingHoursSpecification,
  productJsonLd,
  reviewJsonLd,
  serializeJsonLd,
  type BreadcrumbItem,
  type JsonLdObject,
  type JsonLdValue,
  type LocalBusinessInput,
  type OfferAvailability,
  type OfferInput,
  type PostalAddressInput,
  type ProductInput,
  type RatingSummary,
  type ReviewInput,
} from './domain/json-ld';
export {
  CHANGE_FREQUENCIES,
  SITEMAP_SECTIONS,
  businessSitemapEntries,
  categorySitemapEntries,
  offerSitemapEntry,
  productSitemapEntry,
  staticSitemapEntries,
  type ChangeFrequency,
  type SitemapEntry,
  type SitemapSection,
} from './domain/sitemap';
export {
  OG_IMAGE_KINDS,
  OG_SUBTITLE_MAX,
  OG_TITLE_MAX,
  offerOgImage,
  productOgImage,
  storefrontOgImage,
  type OgBadge,
  type OgBusiness,
  type OgImageData,
  type OgImageKind,
} from './domain/og-image';
export * from './domain/ports';

// Contracts
export * from './contracts';

// Application
export {
  DEFAULT_MARKETPLACE_CONFIG,
  type MarketplaceConfig,
  type MarketplaceDeps,
} from './application/deps';
export {
  PERMISSIONS,
  checkVersion,
  isServiceContext,
  readPlanFlags,
  requireListingAccess,
  requireMemberPermission,
  requirePlatformAdminOrService,
  requireServiceRole,
} from './application/access';
export { createMarketplaceModule, type MarketplaceModule } from './application/module';
export { MarketplaceFollowerLookup, MarketplaceSegmentAudienceLookup } from './application/lookups';
export { createMarketplaceHandlers } from './application/handlers';
export { syncProduct } from './application/handlers/products';
export * from './application/dto';
export {
  filtersFromInput,
  moneyFromDto,
  pageFromInput,
  storefrontPatchFromInput,
} from './application/mappers';
export { UpdateStorefrontUseCase } from './application/update-storefront';
export { FollowBusinessUseCase } from './application/follow-business';
export { UnfollowBusinessUseCase } from './application/unfollow-business';
export { RecordRecentSearchUseCase } from './application/record-recent-search';
export { ClearRecentSearchesUseCase } from './application/clear-recent-searches';
export { CreateAnnouncementUseCase } from './application/create-announcement';
export { UpdateAnnouncementUseCase } from './application/update-announcement';
export { ScheduleAnnouncementUseCase } from './application/schedule-announcement';
export { UnscheduleAnnouncementUseCase } from './application/unschedule-announcement';
export {
  PublishAnnouncementUseCase,
  publishAnnouncement,
} from './application/publish-announcement';
export {
  DEFAULT_PUBLISH_BATCH,
  PublishDueAnnouncementsUseCase,
} from './application/publish-due-announcements';
export { SendTargetedMessageUseCase } from './application/send-targeted-message';
export { RefreshBusinessListingUseCase } from './application/refresh-business-listing';
export {
  DEFAULT_REFRESH_BATCH,
  RefreshStaleListingsUseCase,
} from './application/refresh-stale-listings';
export { SetFeaturedBusinessUseCase } from './application/set-featured-business';
export { BuildJsonLdQuery } from './application/queries/build-json-ld';
export {
  CATEGORY_PAGE_PRODUCTS,
  GetCategoryPageQuery,
} from './application/queries/get-category-page';
export { DEFAULT_MAP_POINTS, GetDirectoryMapQuery } from './application/queries/get-directory-map';
export { GetFollowersFeedQuery } from './application/queries/get-followers-feed';
export { GetHomeFeedQuery, HOME_WINNERS } from './application/queries/get-home-feed';
export { GetOfferPublicQuery } from './application/queries/get-offer-public';
export { GetOgImageDataQuery } from './application/queries/get-og-image-data';
export { GetProductPublicQuery } from './application/queries/get-product-public';
export { GetStorefrontQuery } from './application/queries/get-storefront';
export { GetStorefrontPublicQuery } from './application/queries/get-storefront-public';
export { ListAnnouncementsQuery } from './application/queries/list-announcements';
export { ListBusinessProductsQuery } from './application/queries/list-business-products';
export { ListCategoriesQuery } from './application/queries/list-categories';
export { ListDirectoryQuery } from './application/queries/list-directory';
export { ListFollowingQuery } from './application/queries/list-following';
export { DEFAULT_OFFERS, ListLiveOffersQuery } from './application/queries/list-live-offers';
export { ListPublicAnnouncementsQuery } from './application/queries/list-public-announcements';
export { ListRecentSearchesQuery } from './application/queries/list-recent-searches';
export {
  ListSitemapEntriesQuery,
  SITEMAP_PAGE_SIZE,
} from './application/queries/list-sitemap-entries';
export { DEFAULT_WINNERS, ListWinnersQuery } from './application/queries/list-winners';
export { SearchAllQuery } from './application/queries/search-all';
export { DEFAULT_SUGGESTIONS, SuggestQuery } from './application/queries/suggest';

// Infrastructure. The Vitest contract suites in `infrastructure/__contracts__` are not exported here:
// importing this entry point must never load Vitest at runtime. Test code elsewhere gets them from
// the test-only entry `@pravah/marketplace/testing` (the ADR-0085 pattern).
export * from './infrastructure/in-memory';
export * from './infrastructure/supabase';
export * from './infrastructure/adapters';
export {
  createInMemoryMarketplace,
  createSupabaseMarketplace,
  createSupabaseMarketplaceDeps,
  type InMemoryMarketplace,
  type InMemoryMarketplaceOptions,
  type SupabaseMarketplaceOptions,
} from './infrastructure/factories';
export {
  FakeEntitlementService,
  KIT_CUSTOMER,
  KIT_ORGANIZATION_A,
  KIT_ORGANIZATION_B,
  KIT_OWNER_A,
  createMarketplaceTestKit,
  type MarketplaceTestKit,
} from './infrastructure/test-kit';
