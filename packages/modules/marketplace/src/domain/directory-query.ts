import { decodeCursor, encodeCursor, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { type DirectoryEntry } from './directory-entry';
import { MarketplaceErrors } from './errors';
import { haversineKm, roundKm, type GeoPoint } from './geo';
import { isOpenAt } from './opening-hours';
import { type DirectorySort } from './types';

/** A point to measure from, with an optional radius filter. */
export interface NearFilter {
  readonly point: GeoPoint;
  readonly radiusKm: number | null;
}

/** Business-level filters; products and offers are filtered by the business that owns them. */
export interface DirectoryFilters {
  /** Already expanded to descendants (`food_beverage` → cafe, bakery, ...); empty means any. */
  readonly categories: readonly string[];
  readonly near: NearFilter | null;
  /** Without geolocation the home page falls back to a city. */
  readonly city: string | null;
  readonly openNow: boolean;
  readonly verified: boolean;
  readonly hasOffers: boolean;
  readonly minRating: number | null;
}

export const NO_FILTERS: DirectoryFilters = {
  categories: [],
  near: null,
  city: null,
  openNow: false,
  verified: false,
  hasOffers: false,
  minRating: null,
};

/** Keyset position: a numeric or text sort value plus the unique id tiebreaker. */
export interface SortKey {
  readonly n: number | null;
  readonly t: string | null;
}

export interface KeysetCursor extends SortKey {
  readonly id: string;
}

/**
 * Picks the effective sort. Relevance needs a query (otherwise featured); distance needs a point.
 */
export function resolveSort(
  requested: DirectorySort | null,
  hasQuery: boolean,
  near: NearFilter | null,
): Result<DirectorySort, DomainError> {
  const sort = requested ?? (hasQuery ? 'relevance' : near !== null ? 'distance' : 'featured');
  if (sort === 'distance' && near === null) return err(MarketplaceErrors.LocationRequired());
  if (sort === 'relevance' && !hasQuery) return ok('featured');
  return ok(sort);
}

export function distanceFrom(entry: DirectoryEntry, near: NearFilter | null): number | null {
  if (near === null || entry.location === null) return null;
  return roundKm(haversineKm(near.point, entry.location));
}

/** In-memory mirror of the WHERE clause of `marketplace_search`. */
export function matchesFilters(
  entry: DirectoryEntry,
  filters: DirectoryFilters,
  now: Date,
): boolean {
  if (!entry.isListed) return false;
  if (
    filters.categories.length > 0 &&
    !entry.categories.some((c) => filters.categories.includes(c))
  ) {
    return false;
  }
  if (filters.city !== null && (entry.city ?? '').toLowerCase() !== filters.city.toLowerCase()) {
    return false;
  }
  if (filters.verified && !entry.isVerified) return false;
  if (filters.hasOffers && !entry.hasLiveOffers) return false;
  if (filters.minRating !== null && entry.ratingAverage < filters.minRating) return false;
  if (filters.near?.radiusKm != null) {
    const distance = distanceFrom(entry, filters.near);
    if (distance === null || distance > filters.near.radiusKm) return false;
  }
  if (filters.openNow && !isOpenAt(entry.hours, entry.holidays, entry.timezone, now)) return false;
  return true;
}

/** Sort value per sort (mirrored by `sort_num` / `sort_text` in `marketplace_search`). */
export function sortKeyOf(
  sort: DirectorySort,
  entry: DirectoryEntry,
  distanceKm: number | null,
  score: number,
): SortKey {
  const ratingHundredths = Math.round(entry.ratingAverage * 100);
  switch (sort) {
    case 'relevance':
      return { n: score, t: null };
    case 'featured':
      return {
        n: (entry.isFeatured ? 100_000 : 0) + entry.priorityRank * 1000 + ratingHundredths,
        t: null,
      };
    case 'distance':
      return { n: distanceKm, t: null };
    case 'rating':
      return { n: ratingHundredths * 100_000 + Math.min(entry.ratingCount, 99_999), t: null };
    case 'newest':
      return { n: entry.joinedAt.getTime(), t: null };
    case 'name':
      return { n: null, t: entry.displayName.toLowerCase() };
  }
}

/** Ascending for name and distance (closest first), descending otherwise; ids break ties ascending. */
export function isAscending(sort: DirectorySort): boolean {
  return sort === 'name' || sort === 'distance';
}

function compareValues(a: SortKey, b: SortKey): number {
  if (a.t !== null || b.t !== null) return (a.t ?? '').localeCompare(b.t ?? '');
  // rows without a distance sort last whatever the direction
  if (a.n === null) return b.n === null ? 0 : 1;
  if (b.n === null) return -1;
  return a.n - b.n;
}

/** Total order for one sort: value in the sort direction, then id ascending. */
export function compareByKey(
  sort: DirectorySort,
  a: { key: SortKey; id: string },
  b: { key: SortKey; id: string },
): number {
  const byValue = compareValues(a.key, b.key);
  const nullLast = a.key.n === null || b.key.n === null;
  const directed = isAscending(sort) || nullLast ? byValue : -byValue;
  return directed !== 0 ? directed : a.id.localeCompare(b.id);
}

export function isAfterCursor(
  sort: DirectorySort,
  row: { key: SortKey; id: string },
  cursor: KeysetCursor,
): boolean {
  return compareByKey(sort, row, { key: { n: cursor.n, t: cursor.t }, id: cursor.id }) > 0;
}

export function encodeKeysetCursor(cursor: KeysetCursor): string {
  return encodeCursor(cursor);
}

export function decodeKeysetCursor(cursor: string | undefined): KeysetCursor | null {
  if (cursor === undefined) return null;
  const decoded = decodeCursor<Partial<KeysetCursor>>(cursor);
  if (decoded === null || typeof decoded.id !== 'string') return null;
  return {
    n: typeof decoded.n === 'number' ? decoded.n : null,
    t: typeof decoded.t === 'string' ? decoded.t : null,
    id: decoded.id,
  };
}
