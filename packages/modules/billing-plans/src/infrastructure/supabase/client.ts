import { type SupabaseClient } from '@supabase/supabase-js';

/**
 * The slice of supabase-js the adapters use, typed with `unknown` data so nothing flows as `any`:
 * every row is validated with Zod before it becomes a domain object (CONVENTIONS 6).
 */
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

export interface DbQuery extends PromiseLike<DbResponse> {
  eq(column: string, value: unknown): DbQuery;
  order(column: string, options?: { ascending?: boolean }): DbQuery;
  limit(count: number): DbQuery;
  maybeSingle(): PromiseLike<DbResponse>;
}

export interface DbTable {
  select(columns: string): DbQuery;
}

export interface BillingDb {
  from(table: string): DbTable;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<DbResponse>;
}

/** Narrows a real client to the façade; the structural check happens here, once. */
export function asBillingDb(client: SupabaseClient | BillingDb): BillingDb {
  return client as BillingDb;
}
