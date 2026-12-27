import { CommonErrors, defineError, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import { SalesErrors } from '../../domain/errors';

/** The part of a PostgREST / RPC error the adapters look at. */
export interface PostgrestErrorLike {
  readonly message: string;
  readonly code?: string | undefined;
  readonly details?: string | null | undefined;
  readonly hint?: string | null | undefined;
}

export interface PostgrestResponse {
  readonly data: unknown;
  readonly error: PostgrestErrorLike | null;
}

/** The slice of the supabase-js query builder these adapters use. */
export interface FilterBuilderLike extends PromiseLike<PostgrestResponse> {
  eq(column: string, value: unknown): FilterBuilderLike;
  lt(column: string, value: unknown): FilterBuilderLike;
  order(column: string, options?: { ascending?: boolean }): FilterBuilderLike;
  limit(count: number): FilterBuilderLike;
  maybeSingle(): PromiseLike<PostgrestResponse>;
}

export interface QueryBuilderLike {
  select(columns?: string): FilterBuilderLike;
}

export interface SalesClientLike {
  from(table: string): QueryBuilderLike;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<PostgrestResponse>;
}

/**
 * What the factories accept: a real `SupabaseClient` or a `SalesClientLike`. The parameter types
 * are `never` on purpose: a real client is assignable without TypeScript instantiating its
 * query-builder generics, which are too deep to compare structurally (TS2589).
 */
export interface SalesClient {
  from(relation: never): unknown;
  rpc(fn: never, args?: never): unknown;
}

/** Narrows by assertion; `adapters.test.ts` proves a real client exposes exactly this chain. */
export function asClientLike(client: SalesClient): SalesClientLike {
  return client as SalesClientLike;
}

/** The caller's RLS-bound client, and the service-role client of the worker paths (jobs, handlers). */
export interface SalesClients {
  readonly user: SalesClientLike;
  readonly worker: SalesClientLike;
}

export const RowShapeInvalid = defineError('ROW_SHAPE_INVALID', 'A database row did not match its schema');

const KNOWN_ERRORS = new Map<string, (details?: Readonly<Record<string, unknown>>) => DomainError>(
  [...Object.values(CommonErrors), ...Object.values(SalesErrors)].map((f) => [f.code, f]),
);

/** SQL functions `raise exception 'CODE: message'`; `CODE` alone also works. */
const LEADING_CODE = /^([A-Z][A-Z0-9_]+)(?::\s*(.*))?$/s;

/** Maps a PostgREST error to a domain error; unknown failures become `UNEXPECTED` with the message. */
export function mapSupabaseError(error: PostgrestErrorLike): DomainError {
  const match = LEADING_CODE.exec(error.message.trim());
  if (match) {
    const [, code, rest] = match;
    const factory = code === undefined ? undefined : KNOWN_ERRORS.get(code);
    if (factory) return factory({ detail: rest ?? null });
  }
  if (error.code === '23505') return CommonErrors.Conflict({ message: error.message });
  if (error.code === '42501') return CommonErrors.Forbidden({ message: error.message });
  if (error.code === '28000') return CommonErrors.Unauthenticated();
  if (error.code === '23514' || error.code === '23502' || error.code === '23503') {
    return CommonErrors.ValidationFailed({ message: error.message, code: error.code });
  }
  return CommonErrors.Unexpected({ message: error.message, code: error.code ?? null });
}

export async function run(query: PromiseLike<PostgrestResponse>): Promise<PostgrestResponse> {
  const response = await query;
  return { data: response.data ?? null, error: response.error ?? null };
}

export function parseRow<S extends z.ZodType>(schema: S, data: unknown): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(data);
  return parsed.success
    ? ok(parsed.data)
    : err(RowShapeInvalid({ issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) }));
}

/** Calls an RPC and validates its result (a null result fails unless the schema allows it). */
export async function call<S extends z.ZodType>(
  client: SalesClientLike,
  fn: string,
  args: Record<string, unknown>,
  schema: S,
): Promise<Result<z.output<S>, DomainError>> {
  const { data, error } = await run(client.rpc(fn, args));
  if (error) return err(mapSupabaseError(error));
  return parseRow(schema, data);
}

/** Calls an RPC whose result is not used. */
export async function exec(client: SalesClientLike, fn: string, args: Record<string, unknown>): Promise<Result<void, DomainError>> {
  const { error } = await run(client.rpc(fn, args));
  return error ? err(mapSupabaseError(error)) : ok();
}

/** Runs a table query and validates every row. */
export async function many<S extends z.ZodType>(
  query: PromiseLike<PostgrestResponse>,
  schema: S,
): Promise<Result<z.output<S>[], DomainError>> {
  const { data, error } = await run(query);
  if (error) return err(mapSupabaseError(error));
  if (!Array.isArray(data)) return err(RowShapeInvalid({ reason: 'expected an array' }));
  const rows: z.output<S>[] = [];
  for (const row of data as unknown[]) {
    const parsed = parseRow(schema, row);
    if (!parsed.ok) return parsed;
    rows.push(parsed.value);
  }
  return ok(rows);
}

/** Runs a single-row table query; no row is `null`. */
export async function one<S extends z.ZodType>(
  query: PromiseLike<PostgrestResponse>,
  schema: S,
): Promise<Result<z.output<S> | null, DomainError>> {
  const { data, error } = await run(query);
  if (error) return err(mapSupabaseError(error));
  if (data === null) return ok(null);
  return parseRow(schema, data);
}
