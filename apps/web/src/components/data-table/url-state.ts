/**
 * Table state lives in the URL (`?q=chai&status=paid&page=3`), so a filtered list can be shared,
 * bookmarked and restored with the back button, and Server Components read it from `searchParams`.
 */
export interface TableUrlState {
  readonly q: string;
  /** Offset paging (lists with an exact count). */
  readonly page: number;
  /** Keyset paging (the modules' `Page<T>`): the `nextCursor` that led to this page, if any. */
  readonly cursor: string | null;
  readonly filters: Readonly<Record<string, string>>;
}

export interface TableUrlPatch {
  readonly q?: string;
  readonly page?: number;
  /** `null` goes back to the first page. */
  readonly cursor?: string | null;
  /** `null` or `''` removes a filter. */
  readonly filters?: Readonly<Record<string, string | null>>;
}

export const SEARCH_PARAM = 'q';
export const PAGE_PARAM = 'page';
export const CURSOR_PARAM = 'cursor';

function positivePage(raw: string | null): number {
  const page = Number(raw);
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

/** A page's awaited `searchParams` as `URLSearchParams` (repeated keys keep their first value). */
export function toUrlSearchParams(
  record: Readonly<Record<string, string | readonly string[] | undefined>>,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(record)) {
    const first = typeof value === 'string' ? value : value?.[0];
    if (first !== undefined) params.set(key, first);
  }
  return params;
}

export function readTableState(
  params: Pick<URLSearchParams, 'get'>,
  filterKeys: readonly string[],
): TableUrlState {
  const filters: Record<string, string> = {};
  for (const key of filterKeys) {
    const value = params.get(key);
    if (value) filters[key] = value;
  }
  return {
    q: params.get(SEARCH_PARAM)?.trim() ?? '',
    page: positivePage(params.get(PAGE_PARAM)),
    cursor: params.get(CURSOR_PARAM) || null,
    filters,
  };
}

/**
 * Applies a change and returns the next query string (without `?`). Changing the search or any
 * filter goes back to the first page (page 1, no cursor); defaults (`page=1`, empty values) are
 * left out of the URL.
 */
export function writeTableState(current: string, patch: TableUrlPatch): string {
  const params = new URLSearchParams(current);
  let resetPage = false;
  if (patch.q !== undefined) {
    const q = patch.q.trim();
    if (q) params.set(SEARCH_PARAM, q);
    else params.delete(SEARCH_PARAM);
    resetPage = true;
  }
  for (const [key, value] of Object.entries(patch.filters ?? {})) {
    if (value) params.set(key, value);
    else params.delete(key);
    resetPage = true;
  }
  const page = patch.page ?? (resetPage ? 1 : positivePage(params.get(PAGE_PARAM)));
  if (page > 1) params.set(PAGE_PARAM, String(page));
  else params.delete(PAGE_PARAM);
  const cursor = patch.cursor !== undefined ? patch.cursor : resetPage ? null : undefined;
  if (cursor) params.set(CURSOR_PARAM, cursor);
  else if (cursor === null) params.delete(CURSOR_PARAM);
  params.sort();
  return params.toString();
}

export function pageCountFor(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}
