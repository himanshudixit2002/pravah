import { type GeoPoint } from './types';

/**
 * Directory, search and category filters as URL state. The URL is the source of truth (shareable,
 * back/forward friendly, server-rendered): `parse*` reads search params leniently (unknown or
 * malformed values fall back to defaults, never throw) and `serialize*` writes only what differs
 * from the defaults, in a stable order, so equal filters always produce equal URLs.
 *
 * Coordinates are rounded to two decimals (about 1 km) before they reach the URL: enough for
 * "near me" sorting, not enough to pinpoint where someone lives.
 */
export const DIRECTORY_SORTS = ['relevance', 'featured', 'distance', 'rating', 'newest', 'name'] as const;
export type DirectorySort = (typeof DIRECTORY_SORTS)[number];

export const DIRECTORY_VIEWS = ['list', 'map'] as const;
export type DirectoryView = (typeof DIRECTORY_VIEWS)[number];

/** Radius choices offered by the distance filter, in kilometres. */
export const RADIUS_OPTIONS_KM = [1, 2, 5, 10, 25, 50] as const;
/** Minimum-rating choices offered by the rating filter. */
export const RATING_OPTIONS = [3, 3.5, 4, 4.5] as const;

export const SEARCH_KINDS = ['business', 'product', 'offer'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

const CATEGORY_KEY = /^[a-z][a-z0-9_]{0,59}$/;
const CITY_MAX = 80;
const QUERY_MAX = 100;
const COORDINATE_DECIMALS = 2;

export interface DirectoryFilters {
  readonly category: string | null;
  readonly city: string | null;
  readonly near: GeoPoint | null;
  readonly radiusKm: number | null;
  readonly openNow: boolean;
  readonly hasOffers: boolean;
  readonly verified: boolean;
  readonly minRating: number | null;
  readonly sort: DirectorySort;
  readonly view: DirectoryView;
}

export interface SearchFilters extends DirectoryFilters {
  readonly query: string;
  readonly kind: SearchKind | null;
}

/** What `next/navigation` and page props give us, normalised to one reader. */
export type ParamSource = URLSearchParams | Readonly<Record<string, string | string[] | undefined>>;

function reader(source: ParamSource): (key: string) => string | null {
  if (source instanceof URLSearchParams) return (key) => source.get(key);
  return (key) => {
    const value = source[key];
    const first = Array.isArray(value) ? value[0] : value;
    return first ?? null;
  };
}

export const DEFAULT_DIRECTORY_SORT: DirectorySort = 'featured';
export const DEFAULT_SEARCH_SORT: DirectorySort = 'relevance';

export function defaultDirectoryFilters(sort: DirectorySort = DEFAULT_DIRECTORY_SORT): DirectoryFilters {
  return {
    category: null,
    city: null,
    near: null,
    radiusKm: null,
    openNow: false,
    hasOffers: false,
    verified: false,
    minRating: null,
    sort,
    view: 'list',
  };
}

function oneOf<T extends string>(options: readonly T[], value: string | null): T | null {
  return value !== null && (options as readonly string[]).includes(value) ? (value as T) : null;
}

function flag(value: string | null): boolean {
  return value === '1' || value === 'true';
}

function numberIn(options: readonly number[], value: string | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  return options.includes(parsed) ? parsed : null;
}

export function roundCoordinate(value: number): number {
  const factor = 10 ** COORDINATE_DECIMALS;
  return Math.round(value * factor) / factor;
}

function coordinates(lat: string | null, lng: string | null): GeoPoint | null {
  if (lat === null || lng === null) return null;
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude: roundCoordinate(latitude), longitude: roundCoordinate(longitude) };
}

function text(value: string | null, max: number): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length === 0 ? null : trimmed.slice(0, max);
}

/** Distance sorting and radius filtering need a location; without one they quietly fall back. */
function coherent<T extends DirectoryFilters>(filters: T, fallbackSort: DirectorySort): T {
  if (filters.near !== null) return filters;
  return {
    ...filters,
    radiusKm: null,
    sort: filters.sort === 'distance' ? fallbackSort : filters.sort,
  };
}

export function parseDirectoryFilters(
  source: ParamSource,
  defaultSort: DirectorySort = DEFAULT_DIRECTORY_SORT,
): DirectoryFilters {
  const get = reader(source);
  const category = get('category');
  return coherent(
    {
      category: category !== null && CATEGORY_KEY.test(category) ? category : null,
      city: text(get('city'), CITY_MAX),
      near: coordinates(get('lat'), get('lng')),
      radiusKm: numberIn(RADIUS_OPTIONS_KM, get('radius')),
      openNow: flag(get('open')),
      hasOffers: flag(get('offers')),
      verified: flag(get('verified')),
      minRating: numberIn(RATING_OPTIONS, get('rating')),
      sort: oneOf(DIRECTORY_SORTS, get('sort')) ?? defaultSort,
      view: oneOf(DIRECTORY_VIEWS, get('view')) ?? 'list',
    },
    defaultSort,
  );
}

export function parseSearchFilters(source: ParamSource): SearchFilters {
  const get = reader(source);
  return {
    ...parseDirectoryFilters(source, DEFAULT_SEARCH_SORT),
    query: text(get('q'), QUERY_MAX) ?? '',
    kind: oneOf(SEARCH_KINDS, get('kind')),
  };
}

function writeDirectory(
  params: URLSearchParams,
  filters: DirectoryFilters,
  defaultSort: DirectorySort,
): void {
  if (filters.category) params.set('category', filters.category);
  if (filters.city) params.set('city', filters.city);
  if (filters.near) {
    params.set('lat', String(roundCoordinate(filters.near.latitude)));
    params.set('lng', String(roundCoordinate(filters.near.longitude)));
    if (filters.radiusKm !== null) params.set('radius', String(filters.radiusKm));
  }
  if (filters.openNow) params.set('open', '1');
  if (filters.hasOffers) params.set('offers', '1');
  if (filters.verified) params.set('verified', '1');
  if (filters.minRating !== null) params.set('rating', String(filters.minRating));
  if (filters.sort !== defaultSort) params.set('sort', filters.sort);
  if (filters.view !== 'list') params.set('view', filters.view);
}

export function serializeDirectoryFilters(
  filters: DirectoryFilters,
  defaultSort: DirectorySort = DEFAULT_DIRECTORY_SORT,
): URLSearchParams {
  const params = new URLSearchParams();
  writeDirectory(params, coherent(filters, defaultSort), defaultSort);
  return params;
}

export function serializeSearchFilters(filters: SearchFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.query.trim()) params.set('q', filters.query.trim().slice(0, QUERY_MAX));
  if (filters.kind) params.set('kind', filters.kind);
  writeDirectory(params, coherent(filters, DEFAULT_SEARCH_SORT), DEFAULT_SEARCH_SORT);
  return params;
}

/** `?a=1&b=2`, or `''` when nothing differs from the defaults. */
export function toQueryString(params: URLSearchParams): string {
  const value = params.toString();
  return value ? `?${value}` : '';
}

/** Number of active filters (sort and view excluded), for the "Filters (3)" button. */
export function activeFilterCount(filters: DirectoryFilters): number {
  return [
    filters.category !== null,
    filters.city !== null,
    filters.radiusKm !== null,
    filters.openNow,
    filters.hasOffers,
    filters.verified,
    filters.minRating !== null,
  ].filter(Boolean).length;
}

/** The marketplace `ListDirectory` / `SearchAll` filter input for these filters. */
export interface DirectoryQuery {
  readonly category?: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly radiusKm?: number;
  readonly city?: string;
  readonly openNow?: boolean;
  readonly verified?: boolean;
  readonly hasOffers?: boolean;
  readonly minRating?: number;
  readonly sort: DirectorySort;
}

export function toDirectoryQuery(filters: DirectoryFilters): DirectoryQuery {
  return {
    ...(filters.category ? { category: filters.category } : {}),
    ...(filters.near
      ? { latitude: filters.near.latitude, longitude: filters.near.longitude }
      : {}),
    ...(filters.near && filters.radiusKm !== null ? { radiusKm: filters.radiusKm } : {}),
    ...(filters.city ? { city: filters.city } : {}),
    ...(filters.openNow ? { openNow: true } : {}),
    ...(filters.verified ? { verified: true } : {}),
    ...(filters.hasOffers ? { hasOffers: true } : {}),
    ...(filters.minRating !== null ? { minRating: filters.minRating } : {}),
    sort: filters.sort,
  };
}
