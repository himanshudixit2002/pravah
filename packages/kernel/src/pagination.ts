export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/** Keyset pagination request. `cursor` is opaque to callers. */
export interface PageRequest {
  readonly limit: number;
  readonly cursor?: string;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
  /** Present only when the query computed an exact count. */
  readonly total?: number;
}

export function normalizePageRequest(
  input: { limit?: number | undefined; cursor?: string | null | undefined } = {},
): PageRequest {
  const raw = input.limit ?? DEFAULT_PAGE_SIZE;
  const limit = Number.isFinite(raw)
    ? Math.min(Math.max(Math.trunc(raw), 1), MAX_PAGE_SIZE)
    : DEFAULT_PAGE_SIZE;
  return input.cursor ? { limit, cursor: input.cursor } : { limit };
}

export function emptyPage<T>(): Page<T> {
  return { items: [], nextCursor: null, total: 0 };
}

export function pageOf<T>(items: readonly T[], nextCursor: string | null, total?: number): Page<T> {
  return total === undefined ? { items, nextCursor } : { items, nextCursor, total };
}

/**
 * Takes `limit + 1` rows from a query and turns them into a page, using `cursorOf` for the last kept item.
 */
export function pageFromRows<T>(
  rows: readonly T[],
  limit: number,
  cursorOf: (row: T) => string,
): Page<T> {
  if (rows.length <= limit) return { items: rows, nextCursor: null };
  const kept = rows.slice(0, limit);
  const last = kept[kept.length - 1];
  return { items: kept, nextCursor: last === undefined ? null : cursorOf(last) };
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function toBase64Url(ascii: string): string {
  let out = '';
  for (let i = 0; i < ascii.length; i += 3) {
    const c0 = ascii.charCodeAt(i);
    const c1 = i + 1 < ascii.length ? ascii.charCodeAt(i + 1) : NaN;
    const c2 = i + 2 < ascii.length ? ascii.charCodeAt(i + 2) : NaN;
    out += B64[c0 >> 2];
    out += B64[((c0 & 3) << 4) | (Number.isNaN(c1) ? 0 : c1 >> 4)];
    if (!Number.isNaN(c1)) out += B64[((c1 & 15) << 2) | (Number.isNaN(c2) ? 0 : c2 >> 6)];
    if (!Number.isNaN(c2)) out += B64[c2 & 63];
  }
  return out;
}

function fromBase64Url(encoded: string): string | null {
  if (!/^[A-Za-z0-9\-_]*$/.test(encoded)) return null;
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const ch of encoded) {
    buffer = (buffer << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((buffer >> bits) & 0xff);
    }
  }
  return out;
}

/** Encodes any JSON-serialisable value as an opaque, URL-safe cursor. Works in every JS runtime. */
export function encodeCursor(value: unknown): string {
  return toBase64Url(encodeURIComponent(JSON.stringify(value)));
}

export function decodeCursor<T = unknown>(cursor: string): T | null {
  const ascii = fromBase64Url(cursor);
  if (ascii === null) return null;
  try {
    return JSON.parse(decodeURIComponent(ascii)) as T;
  } catch {
    return null;
  }
}
