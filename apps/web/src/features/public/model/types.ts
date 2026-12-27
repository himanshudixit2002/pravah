import { type MoneyJson } from '@pravah/kernel';

/**
 * View models of the public marketplace: what the pages render, already shaped for the UI (resolved
 * image URLs, internal hrefs). The data hooks in `src/features/public/data/` map module DTOs
 * (marketplace, reviews, engagement, rewards, organizations, billing-plans) onto these, so pages and
 * components never depend on a module's wire format. Dates are ISO strings, money is `MoneyJson`
 * (minor units as an integer string), ids are UUID strings.
 */

export const THEME_PRESETS = ['calm', 'bold', 'festive', 'minimal'] as const;
export type ThemePreset = (typeof THEME_PRESETS)[number];

export const ORDERING_MODES = ['enquiry', 'pay_at_store_or_delivery', 'pay_online'] as const;
export type OrderingMode = (typeof ORDERING_MODES)[number];

export const DOCUMENT_KINDS = ['business', 'product', 'offer'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** A public image: its URL (a public storage object, optionally transformed) and a blur hint. */
export interface ImageView {
  readonly src: string;
  readonly alt: string;
}

export interface GeoPoint {
  readonly latitude: number;
  readonly longitude: number;
}

export interface RatingView {
  /** 0 when there are no reviews yet. */
  readonly average: number;
  readonly count: number;
}

/** Data that carries its own translations (the category taxonomy is edited by platform admins). */
export interface LocalizedName {
  readonly en: string;
  readonly hi: string;
}

/** A business as one name and link, for offers, winners and search hits. */
export interface BusinessRef {
  readonly slug: string;
  readonly name: string;
}

export interface BusinessCardView {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly tagline: string | null;
  readonly categories: readonly string[];
  readonly primaryCategory: string | null;
  /** The primary category's display name from the taxonomy. */
  readonly categoryName: LocalizedName | null;
  readonly city: string | null;
  readonly location: GeoPoint | null;
  readonly isVerified: boolean;
  readonly rating: RatingView;
  readonly hasLiveOffers: boolean;
  readonly isFeatured: boolean;
  readonly isOpenNow: boolean;
  readonly followerCount: number;
  /** Kilometres from the visitor when a location was given. */
  readonly distanceKm: number | null;
  readonly joinedAt: string;
  readonly logo: ImageView | null;
  readonly cover: ImageView | null;
  readonly themePreset: ThemePreset;
  readonly orderingMode: OrderingMode;
  readonly href: string;
}

export interface TimeRange {
  /** `HH:MM`, 24-hour. */
  readonly open: string;
  /** `HH:MM`; `24:00` means midnight, a value below `open` crosses midnight. */
  readonly close: string;
}

export type WeeklyHours = Partial<Record<Weekday, readonly TimeRange[]>>;

export interface ContactView {
  readonly phone: string | null;
  readonly whatsapp: string | null;
  readonly email: string | null;
  readonly website: string | null;
  readonly showCall: boolean;
  readonly showWhatsapp: boolean;
  readonly showDirections: boolean;
}

export interface LocationView {
  readonly id: string;
  readonly name: string;
  readonly line1: string | null;
  readonly line2: string | null;
  readonly city: string | null;
  readonly state: string | null;
  readonly postalCode: string | null;
  readonly location: GeoPoint | null;
  readonly phone: string | null;
  readonly isPrimary: boolean;
}

export const SOCIAL_PLATFORMS = [
  'instagram',
  'facebook',
  'youtube',
  'x',
  'linkedin',
  'google_maps',
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export interface BusinessDetailView extends BusinessCardView {
  readonly contact: ContactView;
  readonly social: Partial<Record<SocialPlatform, string>>;
  readonly hours: WeeklyHours;
  readonly todayHours: readonly TimeRange[];
  readonly holidays: readonly string[];
  readonly timezone: string;
  readonly locations: readonly LocationView[];
}

export interface OfferCardView {
  readonly campaignId: string;
  readonly title: string;
  readonly summary: string | null;
  /** The campaign template (`spend_get`, `tiered_spend`, `draw_entry`...). */
  readonly type: string;
  readonly startsAt: string;
  readonly endsAt: string | null;
  readonly isLive: boolean;
  readonly business: BusinessRef | null;
  readonly href: string | null;
}

export interface WinnerView {
  readonly id: string;
  /** Already masked by the module ("Rahul S."). */
  readonly maskedName: string;
  readonly prizeName: string;
  readonly announcedAt: string;
  readonly drawId: string;
  readonly business: BusinessRef | null;
  /** Opt-in only: a winner's photo appears when they agreed to show it. */
  readonly photo: ImageView | null;
}

export interface CategoryView {
  readonly key: string;
  readonly parentKey: string | null;
  readonly name: LocalizedName;
  readonly businessCount: number;
  readonly href: string;
}

export interface ProductVariantView {
  readonly id: string;
  readonly name: string | null;
  readonly options: Readonly<Record<string, string>>;
  readonly price: MoneyJson;
  readonly mrp: MoneyJson | null;
  readonly isDefault: boolean;
}

export interface ProductCardView {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly productType: 'product' | 'service';
  readonly price: MoneyJson;
  readonly mrp: MoneyJson | null;
  readonly image: ImageView | null;
  readonly isFeatured: boolean;
  readonly rating: RatingView;
  readonly href: string;
}

export interface ProductDetailView extends ProductCardView {
  readonly description: string | null;
  readonly unit: string;
  readonly images: readonly ImageView[];
  readonly variants: readonly ProductVariantView[];
  readonly tags: readonly string[];
  readonly categoryKey: string | null;
  readonly publishedAt: string;
}

export interface AnnouncementView {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly media: readonly ImageView[];
  readonly publishedAt: string;
  readonly business: BusinessRef;
}

export interface DeliveryView {
  readonly pickup: boolean;
  readonly homeDelivery: boolean;
  readonly deliveryFee: MoneyJson;
  readonly minimumOrder: MoneyJson;
  readonly freeDeliveryAbove: MoneyJson | null;
  readonly estimatedMinutes: number | null;
}

/** Counts per star, index 0 = one star ... index 4 = five stars. */
export type RatingHistogram = readonly [number, number, number, number, number];

export interface StorefrontHeroView {
  readonly title: string | null;
  readonly subtitle: string | null;
  readonly image: ImageView | null;
  readonly ctaLabel: string | null;
}

export interface StorefrontSeoView {
  readonly title: string | null;
  readonly description: string | null;
  readonly keywords: readonly string[];
}

/** Everything the storefront page renders from the marketplace read model. */
export interface StorefrontView {
  readonly business: BusinessDetailView;
  readonly hero: StorefrontHeroView;
  readonly story: string | null;
  readonly gallery: readonly ImageView[];
  readonly delivery: DeliveryView;
  readonly seo: StorefrontSeoView;
  readonly ratingHistogram: RatingHistogram;
  readonly products: readonly ProductCardView[];
  readonly offers: readonly OfferCardView[];
  readonly announcements: readonly AnnouncementView[];
}

export interface ProductPageView {
  readonly business: BusinessCardView;
  readonly product: ProductDetailView;
}

export interface OfferPageView {
  readonly business: BusinessCardView;
  readonly offer: OfferCardView;
}

export interface PageOf<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}

export interface MapPointView {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly primaryCategory: string | null;
  readonly location: GeoPoint;
  readonly isVerified: boolean;
  readonly hasLiveOffers: boolean;
}

export interface SearchHitView {
  readonly kind: DocumentKind;
  readonly id: string;
  readonly title: string;
  readonly snippet: string;
  readonly categoryKey: string | null;
  readonly business: BusinessRef;
  readonly distanceKm: number | null;
  readonly href: string;
}

export interface SuggestionView {
  readonly kind: DocumentKind;
  readonly title: string;
  readonly href: string;
}

export interface CategoryPageView {
  readonly category: CategoryView;
  readonly trail: readonly CategoryView[];
  readonly children: readonly CategoryView[];
  readonly businesses: PageOf<BusinessCardView>;
  readonly products: readonly ProductCardView[];
}

export interface HomeFeedView {
  readonly categories: readonly CategoryView[];
  readonly featured: readonly BusinessCardView[];
  readonly newlyJoined: readonly BusinessCardView[];
  readonly liveCampaigns: readonly OfferCardView[];
  readonly trendingOffers: readonly OfferCardView[];
  readonly recentWinners: readonly WinnerView[];
}

export interface ExpiringVoucherView {
  readonly id: string;
  readonly businessName: string;
  readonly title: string;
  readonly value: MoneyJson | null;
  readonly expiresAt: string;
}

export interface UpcomingDrawView {
  readonly id: string;
  readonly businessName: string;
  readonly name: string;
  readonly scheduledAt: string;
  readonly entries: number;
}

/** The signed-in customer's own home sections. */
export interface PersonalHomeView {
  readonly following: readonly BusinessCardView[];
  readonly expiringVouchers: readonly ExpiringVoucherView[];
  readonly upcomingDraws: readonly UpcomingDrawView[];
}

export interface RecentSearchView {
  readonly query: string;
  readonly searchedAt: string;
}

export interface ReviewView {
  readonly id: string;
  readonly rating: number;
  readonly title: string | null;
  readonly body: string | null;
  /** Masked by the reviews module ("Priya M."); `null` shows as "A customer". */
  readonly authorName: string | null;
  readonly verifiedPurchase: boolean;
  readonly postedAt: string;
  readonly editedAt: string | null;
  readonly helpfulCount: number;
  readonly photos: readonly ImageView[];
  readonly reply: { readonly body: string; readonly repliedAt: string } | null;
}

export interface ReviewsView {
  readonly rating: RatingView;
  readonly histogram: RatingHistogram;
  readonly page: PageOf<ReviewView>;
}

export const DRAW_STATUSES = [
  'draft',
  'scheduled',
  'committed',
  'running',
  'completed',
  'cancelled',
] as const;
export type DrawStatus = (typeof DRAW_STATUSES)[number];

export interface DrawTierView {
  readonly tierNo: number;
  readonly name: string;
  readonly prizeName: string;
  readonly winnerCount: number;
}

export interface DrawWinnerView {
  readonly rank: number;
  readonly tierNo: number;
  readonly maskedName: string;
  readonly prizeName: string;
}

/** A draw as anyone may see it: never the server seed before the draw completes. */
export interface DrawPublicView {
  readonly id: string;
  readonly name: string;
  readonly business: BusinessRef;
  readonly campaignId: string | null;
  readonly status: DrawStatus;
  readonly scheduledAt: string | null;
  readonly completedAt: string | null;
  /** The public entropy announced in advance (default: the draw date). */
  readonly entropyAnnounced: string | null;
  readonly seedCommitmentHash: string | null;
  readonly entryListHash: string | null;
  readonly entryCount: number;
  readonly tiers: readonly DrawTierView[];
  readonly winners: readonly DrawWinnerView[];
}

/** The completed draw and its published proof (raw JSON, re-validated in the browser). */
export interface DrawVerificationView {
  readonly draw: DrawPublicView;
  readonly proof: unknown;
}

/** Plain-language lines that explain an offer's rules, terms and eligibility. */
export interface OfferTermsView {
  readonly rules: readonly OfferRuleLine[];
  readonly terms: string | null;
  readonly eligibility: readonly OfferRuleLine[];
  readonly noPurchaseNecessary: boolean;
}

/**
 * One explained rule: a stable message key with parameters (translated by the page) and the
 * module's English fallback text for keys the catalog does not know yet.
 */
export interface OfferRuleLine {
  readonly key: string;
  readonly params: Readonly<Record<string, string | number>>;
  readonly text: string;
}

/**
 * A business's own public profile (organizations module): identity, story, contact and branches.
 * Always available for active businesses; the storefront's showcase comes from the marketplace.
 */
export interface BusinessProfileView {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly story: string | null;
  readonly categories: readonly string[];
  readonly logo: ImageView | null;
  readonly isVerified: boolean;
  readonly timezone: string;
  readonly contact: ContactView;
  readonly social: Partial<Record<SocialPlatform, string>>;
  readonly orderingMode: OrderingMode;
  readonly locations: readonly LocationView[];
  /** The primary branch's weekly hours and holidays. */
  readonly hours: WeeklyHours;
  readonly holidays: readonly string[];
}
