import { type DirectoryFilters, type SearchFilters } from '../model/directory-filters';
import { type Loaded } from '../model/loaded';
import {
  type BusinessCardView,
  type CategoryPageView,
  type CategoryView,
  type DrawPublicView,
  type DrawVerificationView,
  type GeoPoint,
  type HomeFeedView,
  type MapPointView,
  type OfferPageView,
  type OfferTermsView,
  type PageOf,
  type ProductPageView,
  type ReviewsView,
  type SearchHitView,
  type StorefrontView,
  type SuggestionView,
  type WinnerView,
} from '../model/types';

/**
 * The reads the public pages need, one port per module behind them. Adapters map the module's DTOs
 * onto view models (`../model/types.ts`); `./reads.ts` picks the adapter per module, which is the
 * only place that changes when a module gets wired. Every read is anonymous: adapters use the
 * public (anon) container, never the visitor's session.
 */

/** Which public page a JSON-LD document describes (marketplace `BuildJsonLd`). */
export type JsonLdPage =
  | { readonly page: 'storefront'; readonly slug: string }
  | { readonly page: 'product'; readonly slug: string; readonly productSlug: string }
  | { readonly page: 'offer'; readonly slug: string; readonly campaignId: string }
  | { readonly page: 'category'; readonly categoryKey: string };

export interface NearbyInput {
  readonly near: GeoPoint | null;
  readonly city: string | null;
}

export interface SitemapEntry {
  readonly path: string;
  readonly lastModified: string | null;
  readonly changeFrequency: 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never';
  readonly priority: number;
}

export interface MarketplaceReads {
  homeFeed(): Promise<Loaded<HomeFeedView>>;
  nearby(input: NearbyInput): Promise<Loaded<readonly BusinessCardView[]>>;
  directory(filters: DirectoryFilters, cursor: string | null): Promise<Loaded<PageOf<BusinessCardView>>>;
  directoryMap(filters: DirectoryFilters): Promise<Loaded<readonly MapPointView[]>>;
  search(filters: SearchFilters, cursor: string | null): Promise<Loaded<PageOf<SearchHitView>>>;
  suggest(prefix: string): Promise<Loaded<readonly SuggestionView[]>>;
  categories(): Promise<Loaded<readonly CategoryView[]>>;
  /** `null` inside `ready` means "no such category" (404). */
  categoryPage(
    categoryKey: string,
    filters: DirectoryFilters,
    cursor: string | null,
  ): Promise<Loaded<CategoryPageView | null>>;
  storefront(slug: string): Promise<Loaded<StorefrontView | null>>;
  productPage(slug: string, productSlug: string): Promise<Loaded<ProductPageView | null>>;
  offerPage(slug: string, campaignId: string): Promise<Loaded<OfferPageView | null>>;
  /** Global feed without a slug, one business's wall with it. */
  winners(slug: string | null): Promise<Loaded<readonly WinnerView[]>>;
  /** Serialised JSON-LD for the page, ready to inline; `null` when the page has none. */
  jsonLd(page: JsonLdPage): Promise<Loaded<string | null>>;
  sitemapEntries(): Promise<Loaded<readonly SitemapEntry[]>>;
}

export interface ReviewReads {
  /** Visible reviews of a business, newest first, with its aggregate. */
  forBusiness(organizationId: string, cursor: string | null): Promise<Loaded<ReviewsView>>;
  forProduct(productId: string, cursor: string | null): Promise<Loaded<ReviewsView>>;
}

export interface DrawReads {
  /** `null` inside `ready` means "no such public draw" (404). */
  draw(drawId: string): Promise<Loaded<DrawPublicView | null>>;
  /** `null` while the draw has not completed (no proof published yet) or does not exist. */
  verification(drawId: string): Promise<Loaded<DrawVerificationView | null>>;
}

export interface OfferReads {
  /** The campaign's rules in plain language, its terms and eligibility (rewards `PreviewCampaign`). */
  terms(campaignId: string): Promise<Loaded<OfferTermsView | null>>;
}

export interface PublicReads {
  readonly marketplace: MarketplaceReads;
  readonly reviews: ReviewReads;
  readonly draws: DrawReads;
  readonly offers: OfferReads;
}
