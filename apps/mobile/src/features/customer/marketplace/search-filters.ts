import { type SearchFilters } from '../data/marketplace';

export const DEFAULT_SEARCH_FILTERS: SearchFilters = {
  category: null,
  openNow: false,
  hasOffers: false,
  verified: false,
  minRating: null,
  sort: 'relevance',
  near: null,
};

/** How many filters differ from the defaults (the badge on the filter button). */
export function activeFilterCount(filters: SearchFilters): number {
  return [
    filters.category !== null,
    filters.openNow,
    filters.hasOffers,
    filters.verified,
    filters.minRating !== null,
    filters.sort !== 'relevance',
  ].filter(Boolean).length;
}

/** The search parameters a link may carry (`/search?q=…&category=…`). */
export function filtersFromParams(params: { readonly category?: string | undefined }): SearchFilters {
  const category = params.category?.trim() ?? '';
  return { ...DEFAULT_SEARCH_FILTERS, category: category === '' ? null : category.slice(0, 64) };
}
