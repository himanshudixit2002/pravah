import {
  CommonErrors,
  decodeCursor,
  encodeCursor,
  err,
  ok,
  pageFromRows,
  type DomainError,
  type Page,
  type PageRequest,
  type Result,
} from '@pravah/kernel';

/** A row's position: optional leading number (scores), a time and the id tiebreaker. */
export interface KeysetKey {
  readonly rank?: number | undefined;
  readonly at: Date;
  readonly id: string;
}

interface CursorShape {
  readonly r?: number;
  readonly t: string;
  readonly i: string;
}

function compare(a: KeysetKey, b: KeysetKey): number {
  const rank = (a.rank ?? 0) - (b.rank ?? 0);
  if (rank !== 0) return rank;
  const time = a.at.getTime() - b.at.getTime();
  if (time !== 0) return time;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function decode(cursor: string | undefined): Result<KeysetKey | null, DomainError> {
  if (cursor === undefined) return ok(null);
  const raw = decodeCursor<CursorShape>(cursor);
  if (raw === null || typeof raw.t !== 'string' || typeof raw.i !== 'string') {
    return err(CommonErrors.ValidationFailed({ field: 'cursor' }));
  }
  const at = new Date(raw.t);
  if (Number.isNaN(at.getTime())) return err(CommonErrors.ValidationFailed({ field: 'cursor' }));
  return ok({ rank: typeof raw.r === 'number' ? raw.r : undefined, at, id: raw.i });
}

function encode(key: KeysetKey): string {
  return encodeCursor(
    key.rank === undefined
      ? { t: key.at.toISOString(), i: key.id }
      : { r: key.rank, t: key.at.toISOString(), i: key.id },
  );
}

/**
 * Keyset pagination over an in-memory list with the same semantics as the SQL functions: rows
 * strictly after the cursor in the chosen direction, `limit + 1` fetched to know whether a next
 * page exists, a unique id breaking ties.
 */
export function keysetPage<T>(
  rows: readonly T[],
  keyOf: (row: T) => KeysetKey,
  direction: 'asc' | 'desc',
  page: PageRequest,
): Result<Page<T>, DomainError> {
  const cursor = decode(page.cursor);
  if (!cursor.ok) return cursor;
  const sign = direction === 'asc' ? 1 : -1;
  const sorted = [...rows].sort((a, b) => sign * compare(keyOf(a), keyOf(b)));
  const position = cursor.value;
  const after =
    position === null ? sorted : sorted.filter((row) => sign * compare(keyOf(row), position) > 0);
  return ok(pageFromRows(after.slice(0, page.limit + 1), page.limit, (row) => encode(keyOf(row))));
}
