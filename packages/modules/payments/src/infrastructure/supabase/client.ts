import { err, ok, type AsyncResult, type DomainError, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import { mapDbError } from './errors';
import { RowShapeInvalid } from './row-error';

/** What a query or RPC resolves to. `data` is untyped on purpose: rows are validated with Zod. */
export interface DbError {
  readonly message: string;
  readonly code?: string | undefined;
  readonly details?: string | null | undefined;
  readonly hint?: string | null | undefined;
}

export interface DbResponse {
  readonly data: unknown;
  readonly error: DbError | null;
}

export interface DbFilter extends PromiseLike<DbResponse> {
  eq(column: string, value: unknown): DbFilter;
  order(column: string, options?: { ascending?: boolean }): DbFilter;
  limit(count: number): DbFilter;
  maybeSingle(): PromiseLike<DbResponse>;
}

export interface DbTable {
  select(columns?: string): DbFilter;
}

/**
 * The slice of supabase-js the adapters use. Narrowing the surface keeps the adapters typed without
 * generated database types (whose deep generics hit TS2589) and lets tests drive them with a fake.
 */
export interface PaymentsDb {
  from(table: string): DbTable;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<DbResponse>;
}

/**
 * What `asPaymentsDb` accepts: a real `SupabaseClient` or anything shaped like `PaymentsDb`. The `never`
 * parameters let a real client be assigned without TypeScript instantiating its query-builder generics.
 */
export interface PaymentsDbInput {
  from(relation: never): unknown;
  rpc(fn: never, args?: never): unknown;
}

/** The one place that bridges the real client; `supabase.test.ts` proves the chain over `createClient`. */
export function asPaymentsDb(client: PaymentsDbInput): PaymentsDb {
  return client as PaymentsDb;
}

export const PAYMENT_TABLES = {
  events: 'payment_events',
  links: 'payment_links',
  transfers: 'payment_transfers',
  subscriptions: 'gateway_subscriptions',
} as const;

export function parseWith<S extends z.ZodType>(
  schema: S,
  data: unknown,
  what: string,
): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(data);
  return parsed.success
    ? ok(parsed.data)
    : err(
        RowShapeInvalid({
          what,
          issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        }),
      );
}

/** Runs an RPC and validates its result with a row schema. */
export async function callRpc<S extends z.ZodType>(
  db: PaymentsDb,
  fn: string,
  args: Record<string, unknown>,
  schema: S,
): AsyncResult<z.output<S>> {
  const response = await db.rpc(fn, args);
  if (response.error) return err(mapDbError(response.error));
  return parseWith(schema, response.data, fn);
}

/** Runs a single-row select (`maybeSingle`) and validates the row, or null when there is none. */
export async function selectOne<S extends z.ZodType>(
  query: PromiseLike<DbResponse>,
  schema: S,
  what: string,
): AsyncResult<z.output<S> | null> {
  const response = await query;
  if (response.error) return err(mapDbError(response.error));
  if (response.data === null || response.data === undefined) return ok(null);
  return parseWith(schema, response.data, what);
}
