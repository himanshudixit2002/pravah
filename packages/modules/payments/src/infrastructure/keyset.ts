import {
  decodeCursor,
  encodeCursor,
  pageFromRows,
  type Page,
  type PageRequest,
} from '@pravah/kernel';

/** Keyset position: the sort timestamp plus the id as a unique tiebreaker (never the time alone). */
export interface KeysetCursor {
  readonly at: string;
  readonly id: string;
}

export function encodeKeyset(at: Date, id: string): string {
  return encodeCursor({ at: at.toISOString(), id });
}

export function decodeKeyset(cursor: string | undefined): KeysetCursor | null {
  if (cursor === undefined) return null;
  const value = decodeCursor<Partial<KeysetCursor>>(cursor);
  if (value === null || typeof value.at !== 'string' || typeof value.id !== 'string') return null;
  if (Number.isNaN(Date.parse(value.at))) return null;
  return { at: value.at, id: value.id };
}

/** Newest first by `(at, id)`; rows after the cursor only. Used by every in-memory list. */
export function pageNewestFirst<T>(
  rows: readonly T[],
  page: PageRequest,
  key: (row: T) => { readonly at: Date; readonly id: string },
): Page<T> {
  const cursor = decodeKeyset(page.cursor);
  const sorted = [...rows].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    const diff = kb.at.getTime() - ka.at.getTime();
    return diff !== 0 ? diff : kb.id.localeCompare(ka.id);
  });
  const after =
    cursor === null
      ? sorted
      : sorted.filter((row) => {
          const k = key(row);
          const at = Date.parse(cursor.at);
          return k.at.getTime() < at || (k.at.getTime() === at && k.id < cursor.id);
        });
  return pageFromRows(after.slice(0, page.limit + 1), page.limit, (row) => {
    const k = key(row);
    return encodeKeyset(k.at, k.id);
  });
}
