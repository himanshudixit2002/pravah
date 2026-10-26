import { type AnyEventHandler } from '@pravah/events';
import { ClearRecentSearchesUseCase } from './clear-recent-searches';
import { CreateAnnouncementUseCase } from './create-announcement';
import { type MarketplaceDeps } from './deps';
import { FollowBusinessUseCase } from './follow-business';
import { createMarketplaceHandlers } from './handlers';
import { MarketplaceFollowerLookup, MarketplaceSegmentAudienceLookup } from './lookups';
import { PublishAnnouncementUseCase } from './publish-announcement';
import { PublishDueAnnouncementsUseCase } from './publish-due-announcements';
import { BuildJsonLdQuery } from './queries/build-json-ld';
import { GetCategoryPageQuery } from './queries/get-category-page';
import { GetDirectoryMapQuery } from './queries/get-directory-map';
import { GetFollowersFeedQuery } from './queries/get-followers-feed';
import { GetHomeFeedQuery } from './queries/get-home-feed';
import { GetOfferPublicQuery } from './queries/get-offer-public';
import { GetOgImageDataQuery } from './queries/get-og-image-data';
import { GetProductPublicQuery } from './queries/get-product-public';
import { GetStorefrontQuery } from './queries/get-storefront';
import { GetStorefrontPublicQuery } from './queries/get-storefront-public';
import { ListAnnouncementsQuery } from './queries/list-announcements';
import { ListBusinessProductsQuery } from './queries/list-business-products';
import { ListCategoriesQuery } from './queries/list-categories';
import { ListDirectoryQuery } from './queries/list-directory';
import { ListFollowingQuery } from './queries/list-following';
import { ListLiveOffersQuery } from './queries/list-live-offers';
import { ListPublicAnnouncementsQuery } from './queries/list-public-announcements';
import { ListRecentSearchesQuery } from './queries/list-recent-searches';
import { ListSitemapEntriesQuery } from './queries/list-sitemap-entries';
import { ListWinnersQuery } from './queries/list-winners';
import { SearchAllQuery } from './queries/search-all';
import { SuggestQuery } from './queries/suggest';
import { RecordRecentSearchUseCase } from './record-recent-search';
import { RefreshBusinessListingUseCase } from './refresh-business-listing';
import { RefreshStaleListingsUseCase } from './refresh-stale-listings';
import { ScheduleAnnouncementUseCase } from './schedule-announcement';
import { SendTargetedMessageUseCase } from './send-targeted-message';
import { SetFeaturedBusinessUseCase } from './set-featured-business';
import { UnfollowBusinessUseCase } from './unfollow-business';
import { UnscheduleAnnouncementUseCase } from './unschedule-announcement';
import { UpdateAnnouncementUseCase } from './update-announcement';
import { UpdateStorefrontUseCase } from './update-storefront';

/** Every use case, query and handler of the context, wired to one set of dependencies. */
export interface MarketplaceModule {
  readonly useCases: {
    readonly updateStorefront: UpdateStorefrontUseCase;
    readonly followBusiness: FollowBusinessUseCase;
    readonly unfollowBusiness: UnfollowBusinessUseCase;
    readonly recordRecentSearch: RecordRecentSearchUseCase;
    readonly clearRecentSearches: ClearRecentSearchesUseCase;
    readonly createAnnouncement: CreateAnnouncementUseCase;
    readonly updateAnnouncement: UpdateAnnouncementUseCase;
    readonly scheduleAnnouncement: ScheduleAnnouncementUseCase;
    readonly unscheduleAnnouncement: UnscheduleAnnouncementUseCase;
    readonly publishAnnouncement: PublishAnnouncementUseCase;
    readonly publishDueAnnouncements: PublishDueAnnouncementsUseCase;
    readonly sendTargetedMessage: SendTargetedMessageUseCase;
    readonly refreshBusinessListing: RefreshBusinessListingUseCase;
    readonly refreshStaleListings: RefreshStaleListingsUseCase;
    readonly setFeaturedBusiness: SetFeaturedBusinessUseCase;
  };
  readonly queries: {
    readonly getStorefront: GetStorefrontQuery;
    readonly getStorefrontPublic: GetStorefrontPublicQuery;
    readonly getProductPublic: GetProductPublicQuery;
    readonly getOfferPublic: GetOfferPublicQuery;
    readonly listBusinessProducts: ListBusinessProductsQuery;
    readonly listDirectory: ListDirectoryQuery;
    readonly getDirectoryMap: GetDirectoryMapQuery;
    readonly searchAll: SearchAllQuery;
    readonly suggest: SuggestQuery;
    readonly listRecentSearches: ListRecentSearchesQuery;
    readonly listCategories: ListCategoriesQuery;
    readonly getCategoryPage: GetCategoryPageQuery;
    readonly getHomeFeed: GetHomeFeedQuery;
    readonly listFollowing: ListFollowingQuery;
    readonly getFollowersFeed: GetFollowersFeedQuery;
    readonly listAnnouncements: ListAnnouncementsQuery;
    readonly listPublicAnnouncements: ListPublicAnnouncementsQuery;
    readonly listLiveOffers: ListLiveOffersQuery;
    readonly listWinners: ListWinnersQuery;
    readonly buildJsonLd: BuildJsonLdQuery;
    readonly listSitemapEntries: ListSitemapEntriesQuery;
    readonly getOgImageData: GetOgImageDataQuery;
  };
  /** Subscribers to register with the event dispatcher. */
  readonly handlers: readonly AnyEventHandler[];
  /** Audience lookups for `createSupabaseNotifications({ followers, segments })`. */
  readonly followerLookup: MarketplaceFollowerLookup;
  readonly segmentAudienceLookup: MarketplaceSegmentAudienceLookup;
}

export function createMarketplaceModule(deps: MarketplaceDeps): MarketplaceModule {
  return {
    useCases: {
      updateStorefront: new UpdateStorefrontUseCase(deps),
      followBusiness: new FollowBusinessUseCase(deps),
      unfollowBusiness: new UnfollowBusinessUseCase(deps),
      recordRecentSearch: new RecordRecentSearchUseCase(deps),
      clearRecentSearches: new ClearRecentSearchesUseCase(deps),
      createAnnouncement: new CreateAnnouncementUseCase(deps),
      updateAnnouncement: new UpdateAnnouncementUseCase(deps),
      scheduleAnnouncement: new ScheduleAnnouncementUseCase(deps),
      unscheduleAnnouncement: new UnscheduleAnnouncementUseCase(deps),
      publishAnnouncement: new PublishAnnouncementUseCase(deps),
      publishDueAnnouncements: new PublishDueAnnouncementsUseCase(deps),
      sendTargetedMessage: new SendTargetedMessageUseCase(deps),
      refreshBusinessListing: new RefreshBusinessListingUseCase(deps),
      refreshStaleListings: new RefreshStaleListingsUseCase(deps),
      setFeaturedBusiness: new SetFeaturedBusinessUseCase(deps),
    },
    queries: {
      getStorefront: new GetStorefrontQuery(deps),
      getStorefrontPublic: new GetStorefrontPublicQuery(deps),
      getProductPublic: new GetProductPublicQuery(deps),
      getOfferPublic: new GetOfferPublicQuery(deps),
      listBusinessProducts: new ListBusinessProductsQuery(deps),
      listDirectory: new ListDirectoryQuery(deps),
      getDirectoryMap: new GetDirectoryMapQuery(deps),
      searchAll: new SearchAllQuery(deps),
      suggest: new SuggestQuery(deps),
      listRecentSearches: new ListRecentSearchesQuery(deps),
      listCategories: new ListCategoriesQuery(deps),
      getCategoryPage: new GetCategoryPageQuery(deps),
      getHomeFeed: new GetHomeFeedQuery(deps),
      listFollowing: new ListFollowingQuery(deps),
      getFollowersFeed: new GetFollowersFeedQuery(deps),
      listAnnouncements: new ListAnnouncementsQuery(deps),
      listPublicAnnouncements: new ListPublicAnnouncementsQuery(deps),
      listLiveOffers: new ListLiveOffersQuery(deps),
      listWinners: new ListWinnersQuery(deps),
      buildJsonLd: new BuildJsonLdQuery(deps),
      listSitemapEntries: new ListSitemapEntriesQuery(deps),
      getOgImageData: new GetOgImageDataQuery(deps),
    },
    handlers: createMarketplaceHandlers(deps),
    followerLookup: new MarketplaceFollowerLookup(deps.follows),
    segmentAudienceLookup: new MarketplaceSegmentAudienceLookup(deps.messageLog),
  };
}
