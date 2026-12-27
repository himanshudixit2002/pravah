import { type ActorContext, type AsyncResult, type MoneyJson } from '@pravah/kernel';
import { type DrawSummary } from './engagement';
import { type WalletItem } from './rewards';

/**
 * What the customer screens read from the marketplace module (public directory, storefronts,
 * search, follows, announcements). Types are JSON (ISO dates, `MoneyJson`), so query results can be
 * persisted for offline launches; the adapter maps the module's public DTOs onto them.
 */

export interface Coordinates {
  readonly latitude: number;
  readonly longitude: number;
}

/** Published reviews of a business or product: `average` is null until the first review. */
export interface RatingSummary {
  readonly average: number | null;
  readonly count: number;
}

export interface BusinessCard {
  readonly organizationId: string;
  readonly slug: string;
  readonly name: string;
  readonly primaryCategory: string | null;
  readonly city: string | null;
  readonly logoUrl: string | null;
  readonly coverUrl: string | null;
  readonly verified: boolean;
  readonly rating: RatingSummary;
  readonly hasLiveOffers: boolean;
  /** Null when the business has not published opening hours. */
  readonly openNow: boolean | null;
  /** Only when the request carried the customer's location. */
  readonly distanceKm: number | null;
}

export interface Category {
  readonly key: string;
  readonly label: string;
  readonly businessCount: number;
}

/** A live "spend and win" campaign or offer as the public sees it. */
export interface LiveOffer {
  readonly campaignId: string;
  readonly organizationId: string;
  readonly businessSlug: string;
  readonly businessName: string;
  readonly title: string;
  readonly summary: string | null;
  readonly startsAt: string;
  readonly endsAt: string | null;
}

/** One line of the recent-winners ticker; the name is already masked ("Rahul S."). */
export interface WinnerTickerItem {
  readonly id: string;
  readonly drawId: string;
  readonly maskedName: string;
  readonly prizeName: string;
  readonly businessName: string;
  readonly announcedAt: string;
}

/** Signed-in customers also see these (SPEC Home page: personal sections). */
export interface PersonalSections {
  readonly following: readonly BusinessCard[];
  readonly expiringVouchers: readonly WalletItem[];
  readonly upcomingDraws: readonly DrawSummary[];
}

export interface HomeFeed {
  readonly categories: readonly Category[];
  readonly featured: readonly BusinessCard[];
  readonly newlyJoined: readonly BusinessCard[];
  readonly liveOffers: readonly LiveOffer[];
  readonly trendingOffers: readonly LiveOffer[];
  readonly winners: readonly WinnerTickerItem[];
  /** Empty unless the request carried coordinates. */
  readonly nearby: readonly BusinessCard[];
  readonly personal: PersonalSections | null;
}

export const SEARCH_KINDS = ['business', 'product', 'offer'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export const DIRECTORY_SORTS = ['relevance', 'distance', 'rating', 'newest'] as const;
export type DirectorySort = (typeof DIRECTORY_SORTS)[number];

export interface SearchFilters {
  readonly category: string | null;
  readonly openNow: boolean;
  readonly hasOffers: boolean;
  readonly verified: boolean;
  /** 1-5, or null for any rating. */
  readonly minRating: number | null;
  readonly sort: DirectorySort;
  readonly near: Coordinates | null;
}

export interface SearchHit {
  readonly kind: SearchKind;
  readonly id: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly organizationId: string;
  readonly businessSlug: string;
  /** Products only. */
  readonly productSlug: string | null;
  /** Offers only. */
  readonly campaignId: string | null;
  readonly imageUrl: string | null;
  readonly price: MoneyJson | null;
  readonly rating: RatingSummary | null;
  readonly distanceKm: number | null;
}

export interface SearchPage {
  readonly hits: readonly SearchHit[];
  readonly nextCursor: string | null;
}

export interface Suggestion {
  readonly text: string;
  readonly kind: SearchKind;
}

export const ORDERING_MODES = ['enquiry', 'pay_at_store_or_delivery', 'pay_online'] as const;
export type OrderingMode = (typeof ORDERING_MODES)[number];

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface OpeningHours {
  readonly day: Weekday;
  /** Local "HH:MM" in the business's timezone; `closes` may be past midnight ("01:00"). */
  readonly opens: string;
  readonly closes: string;
}

export interface StorefrontContact {
  /** E.164 numbers. */
  readonly phone: string | null;
  readonly whatsapp: string | null;
  readonly email: string | null;
  readonly website: string | null;
}

export interface StorefrontLocation {
  readonly addressLine: string;
  readonly city: string | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
}

export interface ProductCard {
  readonly productId: string;
  readonly slug: string;
  readonly name: string;
  readonly price: MoneyJson;
  readonly mrp: MoneyJson | null;
  readonly imageUrl: string | null;
}

export interface Storefront {
  readonly organizationId: string;
  readonly slug: string;
  readonly name: string;
  readonly tagline: string | null;
  readonly story: string | null;
  readonly logoUrl: string | null;
  readonly coverUrl: string | null;
  readonly gallery: readonly string[];
  readonly categories: readonly string[];
  readonly verified: boolean;
  readonly rating: RatingSummary;
  readonly openNow: boolean | null;
  readonly hours: readonly OpeningHours[];
  readonly timezone: string;
  readonly contact: StorefrontContact;
  readonly location: StorefrontLocation | null;
  readonly orderingMode: OrderingMode;
  readonly pickupAvailable: boolean;
  readonly deliveryAvailable: boolean;
  readonly offers: readonly LiveOffer[];
  readonly products: readonly ProductCard[];
  readonly followerCount: number;
  /** Whether the signed-in customer follows it (false for visitors). */
  readonly following: boolean;
}

export interface ProductVariant {
  readonly variantId: string;
  /** "500 g", "Large / Red"; null for a product without variants. */
  readonly name: string | null;
  readonly price: MoneyJson;
  readonly mrp: MoneyJson | null;
  readonly available: boolean;
}

export interface ProductDetail {
  readonly productId: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string | null;
  readonly images: readonly string[];
  readonly organizationId: string;
  readonly businessSlug: string;
  readonly businessName: string;
  readonly orderingMode: OrderingMode;
  readonly unit: string;
  readonly categoryLabel: string | null;
  readonly variants: readonly ProductVariant[];
  readonly rating: RatingSummary;
}

export interface CampaignDetail {
  readonly campaignId: string;
  readonly organizationId: string;
  readonly businessSlug: string;
  readonly businessName: string;
  readonly title: string;
  readonly summary: string | null;
  /** What the customer earns, one line per tier or rule ("Spend ₹2,000: Silver voucher"). */
  readonly highlights: readonly string[];
  readonly terms: string | null;
  readonly startsAt: string;
  readonly endsAt: string | null;
  readonly active: boolean;
  /** The lucky draw this campaign feeds, if any. */
  readonly drawId: string | null;
}

export interface Announcement {
  readonly id: string;
  readonly organizationId: string;
  readonly businessSlug: string;
  readonly businessName: string;
  readonly businessLogoUrl: string | null;
  readonly title: string;
  readonly body: string;
  readonly mediaUrls: readonly string[];
  readonly publishedAt: string;
}

export interface AnnouncementPage {
  readonly items: readonly Announcement[];
  readonly nextCursor: string | null;
}

export interface SearchInput {
  readonly query: string;
  readonly kind: SearchKind | null;
  readonly filters: SearchFilters;
  readonly cursor: string | null;
}

/** Marketplace use cases the customer screens call (public ones work without a session). */
export interface MarketplaceSource {
  getHomeFeed(input: { readonly near: Coordinates | null }, ctx: ActorContext): AsyncResult<HomeFeed>;
  search(input: SearchInput, ctx: ActorContext): AsyncResult<SearchPage>;
  suggest(input: { readonly prefix: string }, ctx: ActorContext): AsyncResult<readonly Suggestion[]>;
  listRecentSearches(input: Record<string, never>, ctx: ActorContext): AsyncResult<readonly string[]>;
  recordRecentSearch(input: { readonly query: string }, ctx: ActorContext): AsyncResult<void>;
  getStorefront(input: { readonly slug: string }, ctx: ActorContext): AsyncResult<Storefront>;
  getProduct(
    input: { readonly slug: string; readonly productSlug: string },
    ctx: ActorContext,
  ): AsyncResult<ProductDetail>;
  getCampaign(
    input: { readonly slug: string; readonly campaignId: string },
    ctx: ActorContext,
  ): AsyncResult<CampaignDetail>;
  follow(input: { readonly organizationId: string }, ctx: ActorContext): AsyncResult<void>;
  unfollow(input: { readonly organizationId: string }, ctx: ActorContext): AsyncResult<void>;
  listFollowing(
    input: Record<string, never>,
    ctx: ActorContext,
  ): AsyncResult<readonly BusinessCard[]>;
  getFollowingFeed(
    input: { readonly cursor: string | null },
    ctx: ActorContext,
  ): AsyncResult<AnnouncementPage>;
  getAnnouncement(
    input: { readonly organizationId: string; readonly announcementId: string },
    ctx: ActorContext,
  ): AsyncResult<Announcement>;
}
