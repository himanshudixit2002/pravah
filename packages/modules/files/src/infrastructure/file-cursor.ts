import { decodeCursor, encodeCursor } from '@pravah/kernel';
import { z } from 'zod';

/**
 * Keyset position after the last file of a page (`created_at desc, id desc`). `createdAt` is the value
 * exactly as the store returned it: Postgres keeps microseconds, so a millisecond `toISOString()` would
 * skip rows created later within the same millisecond. `id` is the unique tiebreaker.
 */
export interface FileCursor {
  readonly createdAt: string;
  readonly id: string;
}

/**
 * Cursors come back from clients, and the Supabase adapter splices them into a PostgREST filter, so
 * both fields are validated strictly: an ISO 8601 timestamp (offset allowed) and a uuid, nothing else.
 */
const FileCursorSchema = z.strictObject({
  createdAt: z.iso.datetime({ offset: true }),
  id: z.uuid(),
});

/** Opaque cursor for the page that follows `position`. */
export function encodeFileCursor(position: FileCursor): string {
  return encodeCursor({ createdAt: position.createdAt, id: position.id });
}

/** The position a cursor encodes, or `null` when it is not a cursor this module issued. */
export function decodeFileCursor(cursor: string): FileCursor | null {
  const parsed = FileCursorSchema.safeParse(decodeCursor(cursor));
  return parsed.success ? parsed.data : null;
}
