import type { ProductFilterInput, ProductSort, ProductStatus, ProductType } from '@pravah/catalog';
import { SEARCH_PARAM } from '@/components/data-table/url-state';

/**
 * The product list's filters live in the URL (`?q=chai&status=draft&marketplace=published`), so
 * a filtered list can be shared and restored, and the Server Component reads the same values.
 */
export const PRODUCT_FILTER_KEYS = ['status', 'type', 'category', 'marketplace', 'tag', 'sort'] as const;
export type ProductFilterKey = (typeof PRODUCT_FILTER_KEYS)[number];

export const STATUS_FILTERS = ['active', 'draft', 'archived', 'all'] as const;
export const TYPE_FILTERS = ['product', 'service'] as const;
export const MARKETPLACE_FILTERS = ['published', 'featured', 'unpublished'] as const;
export const SORTS = ['newest', 'updated', 'name'] as const satisfies readonly ProductSort[];

export type StatusFilter = (typeof STATUS_FILTERS)[number];
export type MarketplaceFilter = (typeof MARKETPLACE_FILTERS)[number];

export interface ProductListParams {
  readonly text: string;
  readonly status: StatusFilter | null;
  readonly type: ProductType | null;
  readonly categoryId: string | null;
  readonly marketplace: MarketplaceFilter | null;
  readonly tag: string | null;
  readonly sort: ProductSort;
}

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

function first(params: SearchParams, key: string): string | null {
  const value = params[key];
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

function oneOf<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads the URL; unknown or malformed values are ignored rather than failing the page. */
export function readProductListParams(params: SearchParams): ProductListParams {
  const category = first(params, 'category');
  const tag = first(params, 'tag');
  return {
    text: (first(params, SEARCH_PARAM) ?? '').slice(0, 200),
    status: oneOf(first(params, 'status'), STATUS_FILTERS),
    type: oneOf(first(params, 'type'), TYPE_FILTERS),
    categoryId: category !== null && UUID.test(category) ? category : null,
    marketplace: oneOf(first(params, 'marketplace'), MARKETPLACE_FILTERS),
    tag: tag === null ? null : tag.toLowerCase().slice(0, 40),
    sort: oneOf(first(params, 'sort'), SORTS) ?? 'newest',
  };
}

/** The catalog's `ProductFilterInput` for the parameters (absent ones are left out). */
export function toProductFilter(params: ProductListParams): ProductFilterInput {
  const status: ProductStatus | 'all' | undefined = params.status ?? undefined;
  return {
    ...(status === undefined ? {} : { status }),
    ...(params.type === null ? {} : { type: params.type }),
    ...(params.categoryId === null ? {} : { categoryId: params.categoryId }),
    ...(params.marketplace === 'published' ? { isPublished: true } : {}),
    ...(params.marketplace === 'unpublished' ? { isPublished: false } : {}),
    ...(params.marketplace === 'featured' ? { isFeatured: true } : {}),
    ...(params.tag === null ? {} : { tag: params.tag }),
    ...(params.text === '' ? {} : { text: params.text }),
  };
}

/** True when any filter (or the search) narrows the list, so an empty result means "no match". */
export function isFiltered(params: ProductListParams): boolean {
  return (
    params.text !== '' ||
    params.status !== null ||
    params.type !== null ||
    params.categoryId !== null ||
    params.marketplace !== null ||
    params.tag !== null
  );
}

/**
 * The canonical query string of the parameters (sorted, defaults left out). The list re-keys on
 * it, and "load more" and export send it back so the server reads the same filters.
 */
export function toQueryString(params: ProductListParams): string {
  const query = new URLSearchParams();
  if (params.text !== '') query.set(SEARCH_PARAM, params.text);
  if (params.status !== null) query.set('status', params.status);
  if (params.type !== null) query.set('type', params.type);
  if (params.categoryId !== null) query.set('category', params.categoryId);
  if (params.marketplace !== null) query.set('marketplace', params.marketplace);
  if (params.tag !== null) query.set('tag', params.tag);
  if (params.sort !== 'newest') query.set('sort', params.sort);
  query.sort();
  return query.toString();
}
