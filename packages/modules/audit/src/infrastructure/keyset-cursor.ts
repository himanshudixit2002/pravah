import { decodeCursor, encodeCursor, err, isUuid, ok, type Result } from '@pravah/kernel';
import { AuditErrors } from '../domain/errors';

/** Position in a list ordered by (timestamp desc, id desc). Opaque to callers. */
export interface KeysetPosition {
  readonly at: Date;
  readonly id: string;
}

interface CursorPayload {
  readonly t: string;
  readonly i: string;
}

export function encodeKeysetCursor(position: KeysetPosition): string {
  return encodeCursor({ t: position.at.toISOString(), i: position.id } satisfies CursorPayload);
}

export function decodeKeysetCursor(cursor: string | undefined): Result<KeysetPosition | null> {
  if (cursor === undefined) return ok(null);
  const payload = decodeCursor<Partial<CursorPayload>>(cursor);
  if (payload === null || typeof payload !== 'object') return err(AuditErrors.InvalidCursor());
  const at = typeof payload.t === 'string' ? new Date(payload.t) : new Date(NaN);
  if (Number.isNaN(at.getTime()) || !isUuid(payload.i)) return err(AuditErrors.InvalidCursor());
  return ok({ at, id: payload.i });
}

/** True when `row` sorts strictly after `position` in (timestamp desc, id desc) order. */
export function isAfterPosition(row: KeysetPosition, position: KeysetPosition): boolean {
  const byTime = row.at.getTime() - position.at.getTime();
  if (byTime !== 0) return byTime < 0;
  return row.id < position.id;
}

export function compareKeysetDesc(a: KeysetPosition, b: KeysetPosition): number {
  const byTime = b.at.getTime() - a.at.getTime();
  if (byTime !== 0) return byTime;
  return a.id === b.id ? 0 : a.id < b.id ? 1 : -1;
}
