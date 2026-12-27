import { decodeCursor, encodeCursor, isUuid } from '@pravah/kernel';

/** Keyset position of a list row: newest first by time, then id (a unique tiebreaker). */
export interface KeysetCursor {
  readonly at: string;
  readonly id: string;
}

export function encodeKeyset(at: Date, id: string): string {
  return encodeCursor({ at: at.toISOString(), id });
}

/** Malformed or foreign cursors read as "start from the top" rather than failing the list. */
export function decodeKeyset(cursor: string | undefined): KeysetCursor | null {
  if (cursor === undefined) return null;
  const value = decodeCursor<{ at?: unknown; id?: unknown }>(cursor);
  if (value === null || typeof value.at !== 'string' || !isUuid(value.id)) return null;
  if (Number.isNaN(new Date(value.at).getTime())) return null;
  return { at: value.at, id: value.id };
}

/** True when the row comes after the cursor in "newest first, then id descending" order. */
export function isAfter(at: Date, id: string, cursor: KeysetCursor | null): boolean {
  if (cursor === null) return true;
  const time = new Date(cursor.at).getTime();
  return at.getTime() < time || (at.getTime() === time && id < cursor.id);
}

export function newestFirst<T>(rows: readonly T[], key: (row: T) => { at: Date; id: string }): T[] {
  return [...rows].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    return y.at.getTime() - x.at.getTime() || (y.id < x.id ? -1 : y.id > x.id ? 1 : 0);
  });
}
