import { type Page, type PageRequest } from '@pravah/kernel';
import {
  decodeKeysetCursor,
  encodeKeysetCursor,
  type KeysetCursor,
} from '../../domain/directory-query';

export interface KeyedRow<T> {
  readonly item: T;
  readonly n: number | null;
  readonly t: string | null;
  readonly id: string;
}

/**
 * The SQL functions return `limit + 1` rows with their sort values; the extra row only says whether
 * a next page exists, and the cursor is the last kept row's `{n, t, id}`.
 */
export function pageFromKeyed<T>(rows: readonly KeyedRow<T>[], limit: number): Page<T> {
  const kept = rows.slice(0, limit);
  const last = kept.at(-1);
  return {
    items: kept.map((r) => r.item),
    nextCursor:
      rows.length > limit && last !== undefined
        ? encodeKeysetCursor({ n: last.n, t: last.t, id: last.id })
        : null,
  };
}

/** `p_cursor` for the SQL functions; an undecodable cursor starts from the top. */
export function cursorJson(page: PageRequest): KeysetCursor | null {
  return decodeKeysetCursor(page.cursor);
}

/**
 * Keyset filter for "newest first" table reads (timestamps stored at millisecond precision so a
 * JavaScript date in the cursor matches its row exactly).
 */
export function newestFirstFilter(
  page: PageRequest,
  timeColumn: string,
  idColumn: string,
): string | null {
  const cursor = decodeKeysetCursor(page.cursor);
  if (cursor?.n == null) return null;
  const at = new Date(cursor.n).toISOString();
  return `${timeColumn}.lt."${at}",and(${timeColumn}.eq."${at}",${idColumn}.gt."${cursor.id}")`;
}
