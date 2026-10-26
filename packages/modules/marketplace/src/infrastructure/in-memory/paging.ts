import { pageFromRows, type Page, type PageRequest } from '@pravah/kernel';
import {
  compareByKey,
  decodeKeysetCursor,
  encodeKeysetCursor,
  isAfterCursor,
  type SortKey,
} from '../../domain/directory-query';
import { type DirectorySort } from '../../domain/types';

export interface Keyed<T> {
  readonly item: T;
  readonly key: SortKey;
  readonly id: string;
}

/**
 * Keyset paging over in-memory rows with the same ordering and cursor format as the SQL functions:
 * sort value in the sort's direction, the id ascending as tiebreaker, rows strictly after the cursor.
 * Plain "newest first" lists use the `newest` direction with a timestamp key.
 */
export function keysetPage<T>(
  rows: readonly Keyed<T>[],
  sort: DirectorySort,
  page: PageRequest,
): Page<Keyed<T>> {
  const sorted = [...rows].sort((a, b) => compareByKey(sort, a, b));
  const cursor = decodeKeysetCursor(page.cursor);
  const after = cursor === null ? sorted : sorted.filter((row) => isAfterCursor(sort, row, cursor));
  return pageFromRows(after, page.limit, (row) => encodeKeysetCursor({ ...row.key, id: row.id }));
}

/** A newest-first key from a date. */
export function timeKey(at: Date): SortKey {
  return { n: at.getTime(), t: null };
}

export function mapPage<T, U>(page: Page<Keyed<T>>, fn: (item: T) => U): Page<U> {
  return { items: page.items.map((row) => fn(row.item)), nextCursor: page.nextCursor };
}
