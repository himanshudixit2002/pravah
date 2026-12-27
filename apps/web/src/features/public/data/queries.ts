import 'server-only';
import { cacheLife, cacheTag } from 'next/cache';
import { cacheTags } from '@/lib/cache-tags';
import { getPublicBusinessProfile } from '@/server/query';
import { type DirectoryFilters, type SearchFilters } from '../model/directory-filters';
import { type Loaded } from '../model/loaded';
import {
  type BusinessCardView,
  type BusinessProfileView,
  type CategoryPageView,
  type CategoryView,
  type DrawPublicView,
  type DrawVerificationView,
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
import { resolveImage } from './images';
import { type JsonLdPage, type NearbyInput, type SitemapEntry } from './ports';
import { toBusinessProfile } from './profile';
import { getPublicReads } from './reads';

/**
 * Cached public reads for pages (`'use cache'`, Cache Components): shared by every visitor, never
 * reading cookies or headers. Entity pages are tagged per `src/lib/cache-tags.ts`, so a dashboard
 * write (`expireTags(cacheTags.storefront(slug))`, `cacheTags.product(id)`, `cacheTags.campaign(id)`)
 * refreshes them at once; lists (home, directory, search) refresh on a short time-based lifetime.
 */

export async function loadHomeFeed(): Promise<Loaded<HomeFeedView>> {
  'use cache';
  cacheLife('minutes');
  return getPublicReads().marketplace.homeFeed();
}

export async function loadNearby(input: NearbyInput): Promise<Loaded<readonly BusinessCardView[]>> {
  'use cache';
  cacheLife('minutes');
  return getPublicReads().marketplace.nearby(input);
}

export async function loadDirectory(
  filters: DirectoryFilters,
  cursor: string | null,
): Promise<Loaded<PageOf<BusinessCardView>>> {
  'use cache';
  cacheLife('minutes');
  return getPublicReads().marketplace.directory(filters, cursor);
}

export async function loadDirectoryMap(filters: DirectoryFilters): Promise<Loaded<readonly MapPointView[]>> {
  'use cache';
  cacheLife('minutes');
  return getPublicReads().marketplace.directoryMap(filters);
}

export async function loadSearch(
  filters: SearchFilters,
  cursor: string | null,
): Promise<Loaded<PageOf<SearchHitView>>> {
  'use cache';
  cacheLife('minutes');
  return getPublicReads().marketplace.search(filters, cursor);
}

export async function loadSuggestions(prefix: string): Promise<Loaded<readonly SuggestionView[]>> {
  'use cache';
  cacheLife('minutes');
  return getPublicReads().marketplace.suggest(prefix);
}

export async function loadCategories(): Promise<Loaded<readonly CategoryView[]>> {
  'use cache';
  cacheLife('hours');
  return getPublicReads().marketplace.categories();
}

export async function loadCategoryPage(
  categoryKey: string,
  filters: DirectoryFilters,
  cursor: string | null,
): Promise<Loaded<CategoryPageView | null>> {
  'use cache';
  cacheLife('minutes');
  return getPublicReads().marketplace.categoryPage(categoryKey, filters, cursor);
}

/** The business's own public profile, or `null` for an unknown or inactive slug. */
export async function loadBusinessProfile(slug: string): Promise<BusinessProfileView | null> {
  'use cache';
  cacheLife('minutes');
  cacheTag(cacheTags.storefront(slug));
  const profile = await getPublicBusinessProfile(slug);
  if (!profile) return null;
  cacheTag(cacheTags.org(profile.id));
  return toBusinessProfile(profile, await resolveImage(profile.logoFileId, profile.displayName));
}

export async function loadStorefront(slug: string): Promise<Loaded<StorefrontView | null>> {
  'use cache';
  cacheLife('minutes');
  cacheTag(cacheTags.storefront(slug));
  return getPublicReads().marketplace.storefront(slug);
}

export async function loadProductPage(slug: string, productSlug: string): Promise<Loaded<ProductPageView | null>> {
  'use cache';
  cacheLife('minutes');
  cacheTag(cacheTags.storefront(slug));
  const page = await getPublicReads().marketplace.productPage(slug, productSlug);
  if (page.status === 'ready' && page.value) cacheTag(cacheTags.product(page.value.product.id));
  return page;
}

export async function loadOfferPage(slug: string, campaignId: string): Promise<Loaded<OfferPageView | null>> {
  'use cache';
  cacheLife('minutes');
  cacheTag(cacheTags.storefront(slug), cacheTags.campaign(campaignId));
  return getPublicReads().marketplace.offerPage(slug, campaignId);
}

export async function loadOfferTerms(campaignId: string): Promise<Loaded<OfferTermsView | null>> {
  'use cache';
  cacheLife('minutes');
  cacheTag(cacheTags.campaign(campaignId));
  return getPublicReads().offers.terms(campaignId);
}

export async function loadWinners(slug: string | null): Promise<Loaded<readonly WinnerView[]>> {
  'use cache';
  cacheLife('minutes');
  if (slug) cacheTag(cacheTags.storefront(slug));
  return getPublicReads().marketplace.winners(slug);
}

export async function loadJsonLd(page: JsonLdPage): Promise<Loaded<string | null>> {
  'use cache';
  cacheLife('minutes');
  if (page.page !== 'category') cacheTag(cacheTags.storefront(page.slug));
  if (page.page === 'offer') cacheTag(cacheTags.campaign(page.campaignId));
  return getPublicReads().marketplace.jsonLd(page);
}

export async function loadSitemapEntries(): Promise<Loaded<readonly SitemapEntry[]>> {
  'use cache';
  cacheLife('hours');
  return getPublicReads().marketplace.sitemapEntries();
}

export async function loadBusinessReviews(organizationId: string, cursor: string | null): Promise<Loaded<ReviewsView>> {
  'use cache';
  cacheLife('minutes');
  cacheTag(cacheTags.org(organizationId));
  return getPublicReads().reviews.forBusiness(organizationId, cursor);
}

export async function loadProductReviews(productId: string, cursor: string | null): Promise<Loaded<ReviewsView>> {
  'use cache';
  cacheLife('minutes');
  cacheTag(cacheTags.product(productId));
  return getPublicReads().reviews.forProduct(productId, cursor);
}

/** Draw pages change state in real time; the live page subscribes and re-reads on its own. */
export async function loadDraw(drawId: string): Promise<Loaded<DrawPublicView | null>> {
  'use cache';
  cacheLife('seconds');
  return getPublicReads().draws.draw(drawId);
}

export async function loadDrawVerification(drawId: string): Promise<Loaded<DrawVerificationView | null>> {
  'use cache';
  // A published proof never changes; until it exists, ask again soon.
  cacheLife('minutes');
  return getPublicReads().draws.verification(drawId);
}
