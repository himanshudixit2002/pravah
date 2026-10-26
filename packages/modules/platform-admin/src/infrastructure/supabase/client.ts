import {
  CommonErrors,
  decodeCursor,
  defineError,
  encodeCursor,
  err,
  ok,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { type z } from 'zod';
import { PlatformAdminErrors } from '../../domain/errors';

/** The part of a PostgREST / RPC error the adapters look at. */
export interface PostgrestErrorLike {
  readonly message: string;
  readonly code?: string | undefined;
  readonly details?: string | null | undefined;
  readonly hint?: string | null | undefined;
}

export interface QueryResponse {
  readonly data: unknown;
  readonly error: PostgrestErrorLike | null;
}

/*
 * The slice of supabase-js the adapters touch, as structural types (the identity-access and
 * catalog pattern): adapters are unit-tested with plain objects and no query-builder generic is
 * ever instantiated, which is what triggers TS2589 when supabase-js types are wrapped.
 */

/** A PostgREST filter chain; every step can be awaited for `{ data, error }`. */
export interface PlatformAdminFilterBuilder extends PromiseLike<unknown> {
  select(columns?: string): PlatformAdminFilterBuilder;
  eq(column: string, value: unknown): PlatformAdminFilterBuilder;
  order(column: string, options?: { ascending?: boolean }): PlatformAdminFilterBuilder;
}

export interface PlatformAdminQueryBuilder {
  select(columns?: string): PlatformAdminFilterBuilder;
}

/** Tables are only read (settings, taxonomy); every write and every list is an RPC. */
export interface PlatformAdminClientLike {
  from(table: string): PlatformAdminQueryBuilder;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<unknown>;
}

/**
 * What the adapters and factories accept: a real `SupabaseClient` or a `PlatformAdminClientLike`.
 * The parameter types are `never` on purpose, so a real client is assignable without TypeScript
 * comparing its query-builder generics structurally (TS2589).
 */
export interface PlatformAdminClient {
  from(relation: never): unknown;
  rpc(fn: never, args?: never): unknown;
}

/**
 * Narrows by assertion; `adapters.test.ts` proves at runtime that a real supabase-js client exposes
 * every step of the chain the adapters use.
 */
export function asPlatformAdminClientLike(client: PlatformAdminClient): PlatformAdminClientLike {
  return client as PlatformAdminClientLike;
}

/** Every builder is awaited through this helper so an untyped response never reaches adapter code. */
export async function run(query: PromiseLike<unknown>): Promise<QueryResponse> {
  const response = (await query) as { data?: unknown; error?: PostgrestErrorLike | null };
  return { data: response.data ?? null, error: response.error ?? null };
}

const KNOWN_ERRORS = new Map<
  string,
  (details?: Readonly<Record<string, unknown>>, message?: string) => DomainError
>([...Object.values(CommonErrors), ...Object.values(PlatformAdminErrors)].map((f) => [f.code, f]));

/** SQL functions `raise exception 'CODE: message'`; `CODE` alone also works. */
const LEADING_CODE = /^([A-Z][A-Z0-9_]+)(?::\s*(.*))?$/s;

/** Unique-constraint names mapped to the domain error a duplicate means (races past the checks). */
const UNIQUE_VIOLATIONS: readonly (readonly [string, () => DomainError])[] = [
  ['moderation_cases_one_open_per_reporter_idx', () => PlatformAdminErrors.ReportDuplicate()],
  ['blocklist_entries_kind_value_key', () => PlatformAdminErrors.BlocklistEntryExists()],
  ['platform_admins_pkey', () => PlatformAdminErrors.AlreadyPlatformAdmin()],
  ['platform_categories_pkey', () => PlatformAdminErrors.CategoryExists()],
];

export const RowShapeInvalid = defineError(
  'ROW_SHAPE_INVALID',
  'A database row did not match its schema',
);

/** Maps a PostgREST error to a domain error; unknown failures become `UNEXPECTED` with the message. */
export function mapSupabaseError(error: PostgrestErrorLike): DomainError {
  const match = LEADING_CODE.exec(error.message.trim());
  if (match) {
    const [, code, rest] = match;
    const factory = code === undefined ? undefined : KNOWN_ERRORS.get(code);
    if (factory) return factory({ detail: rest ?? null });
  }
  if (error.code === '23505') {
    const text = `${error.message} ${error.details ?? ''}`;
    const hit = UNIQUE_VIOLATIONS.find(([name]) => text.includes(name));
    if (hit) return hit[1]();
    return CommonErrors.Conflict({ message: error.message });
  }
  if (error.code === '42501') return CommonErrors.Forbidden({ message: error.message });
  if (error.code === '28000') return CommonErrors.Unauthenticated();
  if (
    error.code === '23514' ||
    error.code === '23502' ||
    error.code === '23503' ||
    error.code === '22P02'
  ) {
    return CommonErrors.ValidationFailed({ message: error.message, code: error.code });
  }
  return CommonErrors.Unexpected({ message: error.message, code: error.code ?? null });
}

/** Validates `data` with a row schema; a mismatch is a programming error surfaced as a Result. */
export function parseRow<S extends z.ZodType>(
  schema: S,
  data: unknown,
): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(data);
  return parsed.success
    ? ok(parsed.data)
    : err(
        RowShapeInvalid({
          issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        }),
      );
}

/** Runs a query and validates the (single or null) row. */
export async function one<S extends z.ZodType>(
  query: PromiseLike<unknown>,
  schema: S,
): Promise<Result<z.output<S> | null, DomainError>> {
  const { data, error } = await run(query);
  if (error) return err(mapSupabaseError(error));
  if (data === null || data === undefined) return ok(null);
  return parseRow(schema, data);
}

/** Runs a query that must return a row (RPC results) and returns it. */
export async function exactlyOne<S extends z.ZodType>(
  query: PromiseLike<unknown>,
  schema: S,
  what: string,
): Promise<Result<z.output<S>, DomainError>> {
  const row = await one(query, schema);
  if (!row.ok) return row;
  if (row.value === null)
    return err(CommonErrors.Unexpected({ message: `${what} returned no row` }));
  return ok(row.value);
}

/** Runs a query and validates every row. */
export async function many<S extends z.ZodType>(
  query: PromiseLike<unknown>,
  schema: S,
): Promise<Result<z.output<S>[], DomainError>> {
  const { data, error } = await run(query);
  if (error) return err(mapSupabaseError(error));
  if (data === null) return ok([]);
  if (!Array.isArray(data)) return err(RowShapeInvalid({ reason: 'expected an array' }));
  const rows: z.output<S>[] = [];
  for (const row of data as unknown[]) {
    const parsed = parseRow(schema, row);
    if (!parsed.ok) return parsed;
    rows.push(parsed.value);
  }
  return ok(rows);
}

/** Keyset position carried by the opaque cursor: an optional score, a timestamp and the id. */
export interface CursorPosition {
  readonly rank: number | null;
  readonly at: string;
  readonly id: string;
}

export function encodeKeyset(rank: number | null, at: Date, id: string): string {
  return encodeCursor(
    rank === null ? { t: at.toISOString(), i: id } : { r: rank, t: at.toISOString(), i: id },
  );
}

/** The cursor arguments every list RPC takes (`p_cursor_at`, `p_cursor_id`). */
export function decodeKeyset(
  cursor: string | undefined,
): Result<CursorPosition | null, DomainError> {
  if (cursor === undefined) return ok(null);
  const raw = decodeCursor<{ r?: unknown; t?: unknown; i?: unknown }>(cursor);
  if (
    raw === null ||
    typeof raw.t !== 'string' ||
    typeof raw.i !== 'string' ||
    Number.isNaN(Date.parse(raw.t))
  ) {
    return err(CommonErrors.ValidationFailed({ field: 'cursor' }));
  }
  return ok({ rank: typeof raw.r === 'number' ? raw.r : null, at: raw.t, id: raw.i });
}
