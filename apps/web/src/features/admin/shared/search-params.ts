import type { Route } from 'next';
import { toUrlSearchParams } from '@/components/data-table/url-state';

export type SearchParamsRecord = Readonly<Record<string, string | string[] | undefined>>;

/** A page's awaited `searchParams` value as one string (repeated keys keep their first value). */
export function firstParam(value: string | readonly string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : value?.[0];
}

/**
 * The current list URL with some parameters changed (`null` removes one): opens a detail sheet
 * (`?business=<id>`) while keeping the search, filters and page.
 */
export function hrefWith(
  path: string,
  query: SearchParamsRecord,
  patch: Readonly<Record<string, string | null>>,
): Route {
  const params = toUrlSearchParams(query);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  params.sort();
  const search = params.toString();
  return (search ? `${path}?${search}` : path) as Route;
}
