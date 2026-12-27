import {
  CommonErrors,
  decodeCursor,
  encodeCursor,
  err,
  ok,
  type DomainError,
  type Page,
  type Result,
} from '@pravah/kernel';

/** Keyset position for newest-first lists: `(at desc, id desc)`, the id breaking ties. */
export interface KeysetCursor {
  readonly at: string;
  readonly id: string;
}

export function cursorOf(at: Date, id: string): string {
  return encodeCursor({ at: at.toISOString(), id });
}

/** `undefined` starts from the top; a cursor that does not decode is a client error, not a crash. */
export function parseCursor(cursor: string | undefined): Result<KeysetCursor | null, DomainError> {
  if (cursor === undefined) return ok(null);
  const decoded = decodeCursor<Partial<KeysetCursor>>(cursor);
  if (
    decoded === null ||
    typeof decoded !== 'object' ||
    typeof decoded.at !== 'string' ||
    typeof decoded.id !== 'string' ||
    Number.isNaN(new Date(decoded.at).getTime())
  ) {
    return err(CommonErrors.ValidationFailed({ field: 'cursor', reason: 'invalid cursor' }));
  }
  return ok({ at: decoded.at, id: decoded.id });
}

/** True when a row comes strictly after the cursor in `(at desc, id desc)` order. */
export function isAfter(at: Date, id: string, cursor: KeysetCursor): boolean {
  const c = new Date(cursor.at).getTime();
  return at.getTime() < c || (at.getTime() === c && id < cursor.id);
}

/** Sorts newest first, skips to the cursor and takes one page (in-memory lists). */
export function newestFirstPage<T>(
  rows: readonly T[],
  limit: number,
  cursor: string | undefined,
  key: (row: T) => { readonly at: Date; readonly id: string },
): Result<Page<T>, DomainError> {
  const parsed = parseCursor(cursor);
  if (!parsed.ok) return parsed;
  const position = parsed.value;
  const sorted = [...rows].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    const diff = kb.at.getTime() - ka.at.getTime();
    return diff !== 0 ? diff : ka.id < kb.id ? 1 : ka.id > kb.id ? -1 : 0;
  });
  const after =
    position === null ? sorted : sorted.filter((r) => isAfter(key(r).at, key(r).id, position));
  const items = after.slice(0, limit);
  const last = items[items.length - 1];
  return ok({
    items,
    nextCursor:
      after.length > limit && last !== undefined ? cursorOf(key(last).at, key(last).id) : null,
  });
}
