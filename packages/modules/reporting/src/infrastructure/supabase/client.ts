import { CommonErrors, defineError, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import { reportingErrorByCode } from '../../domain/errors';

/**
 * The slice of supabase-js the adapters use, as structural types: no generated `Database` type,
 * and tests substitute a plain fake. Every row that comes back is validated with Zod.
 */
export interface PostgrestErrorLike {
  readonly message: string;
  readonly code?: string | null | undefined;
  readonly details?: string | null | undefined;
  readonly hint?: string | null | undefined;
}

export interface PostgrestResponse {
  readonly data: unknown;
  readonly error: PostgrestErrorLike | null;
}

export interface FilterBuilderLike extends PromiseLike<PostgrestResponse> {
  select(columns?: string): FilterBuilderLike;
  eq(column: string, value: unknown): FilterBuilderLike;
  in(column: string, values: readonly unknown[]): FilterBuilderLike;
  gte(column: string, value: unknown): FilterBuilderLike;
  lte(column: string, value: unknown): FilterBuilderLike;
  order(column: string, options?: { ascending?: boolean }): FilterBuilderLike;
  limit(count: number): FilterBuilderLike;
  maybeSingle(): PromiseLike<PostgrestResponse>;
}

export interface QueryBuilderLike {
  select(columns?: string): FilterBuilderLike;
  insert(values: Record<string, unknown>): FilterBuilderLike;
  update(values: Record<string, unknown>): FilterBuilderLike;
  delete(): FilterBuilderLike;
}

export interface SupabaseClientLike {
  from(table: string): QueryBuilderLike;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<PostgrestResponse>;
}

/**
 * What the factories accept: a real `SupabaseClient` or a `SupabaseClientLike`. The parameter
 * types are `never` on purpose: a real client is assignable without TypeScript instantiating its
 * deep query-builder generics (TS2589).
 */
export interface ReportingSupabaseClient {
  from(relation: never): unknown;
  rpc(fn: never, args?: never): unknown;
}

/** Narrows by assertion; `adapters.test.ts` proves a real client exposes the chain used here. */
export function asClientLike(client: ReportingSupabaseClient): SupabaseClientLike {
  return client as SupabaseClientLike;
}

export const RowShapeInvalid = defineError(
  'ROW_SHAPE_INVALID',
  'A database row did not match its schema',
);

const LEADING_CODE = /^([A-Z][A-Z0-9_]+)(?::\s*(.*))?$/s;

/**
 * SQL functions raise `'CODE: message'`: the leading code picks the domain error. Privilege and
 * authentication SQLSTATEs map to their common errors; anything else is `UNEXPECTED`.
 */
export function mapPostgrestError(error: PostgrestErrorLike): DomainError {
  const match = LEADING_CODE.exec(error.message.trim());
  const factory = match?.[1] === undefined ? undefined : reportingErrorByCode(match[1]);
  if (factory !== undefined) return factory(match?.[2] ? { reason: match[2] } : undefined);
  if (error.code === '23505') return CommonErrors.Conflict({ message: error.message });
  if (error.code === '42501') return CommonErrors.Forbidden({ message: error.message });
  if (error.code === '28000') return CommonErrors.Unauthenticated();
  return CommonErrors.Unexpected({ message: error.message, code: error.code ?? null });
}

export async function run(
  query: PromiseLike<PostgrestResponse>,
): Promise<Result<unknown, DomainError>> {
  const response = await query;
  return response.error === null
    ? ok(response.data ?? null)
    : err(mapPostgrestError(response.error));
}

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

/** Runs a query and validates its single row (`null` when there is none). */
export async function one<S extends z.ZodType>(
  query: PromiseLike<PostgrestResponse>,
  schema: S,
): Promise<Result<z.output<S> | null, DomainError>> {
  const data = await run(query);
  if (!data.ok) return data;
  return data.value === null ? ok(null) : parseRow(schema, data.value);
}

/** Runs a query and validates every row. */
export async function many<S extends z.ZodType>(
  query: PromiseLike<PostgrestResponse>,
  schema: S,
): Promise<Result<z.output<S>[], DomainError>> {
  const data = await run(query);
  if (!data.ok) return data;
  if (!Array.isArray(data.value)) return err(RowShapeInvalid({ reason: 'expected an array' }));
  const rows: z.output<S>[] = [];
  for (const row of data.value as unknown[]) {
    const parsed = parseRow(schema, row);
    if (!parsed.ok) return parsed;
    rows.push(parsed.value);
  }
  return ok(rows);
}
