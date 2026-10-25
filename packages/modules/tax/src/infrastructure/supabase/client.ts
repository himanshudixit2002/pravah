import { type SupabaseClient } from '@supabase/supabase-js';

/** What a query or RPC resolves to. `data` is untyped on purpose: rows are validated with Zod. */
export interface SupabaseResponse {
  readonly data: unknown;
  readonly error: {
    readonly message: string;
    readonly code?: string;
    readonly details?: string;
  } | null;
}

export interface SupabaseFilter extends PromiseLike<SupabaseResponse> {
  select(columns?: string): SupabaseFilter;
  eq(column: string, value: unknown): SupabaseFilter;
  in(column: string, values: readonly unknown[]): SupabaseFilter;
  gt(column: string, value: unknown): SupabaseFilter;
  lte(column: string, value: unknown): SupabaseFilter;
  like(column: string, pattern: string): SupabaseFilter;
  /** PostgREST `or` syntax, used for "effective_to is null or effective_to >= date". */
  or(filters: string): SupabaseFilter;
  order(column: string, options?: { ascending?: boolean }): SupabaseFilter;
  limit(count: number): SupabaseFilter;
  maybeSingle(): PromiseLike<SupabaseResponse>;
}

export interface SupabaseTable {
  select(columns?: string): SupabaseFilter;
}

/**
 * The slice of supabase-js the adapters use. Reads go through PostgREST under RLS; every write is a
 * SQL function (`rpc`). Narrowing the surface keeps the adapters typed without generated database types
 * and lets tests drive them with a scripted fake.
 */
export interface SupabaseLike {
  from(table: string): SupabaseTable;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<SupabaseResponse>;
}

/** The real client is structurally richer than `SupabaseLike`; this is the one place that bridges them. */
export function asSupabaseLike(client: SupabaseClient): SupabaseLike {
  const bridge: unknown = client;
  return bridge as SupabaseLike;
}

export const TABLES = {
  hsnMaster: 'hsn_master',
  rateSchedule: 'gst_rate_schedule',
  ledger: 'gst_ledger',
} as const;

export const FUNCTIONS = {
  rateFor: 'tax_rate_for',
  suggestHsn: 'tax_suggest_hsn',
  adminUpsertRate: 'tax_admin_upsert_rate',
  adminUpsertRates: 'tax_admin_upsert_rates',
  ledgerUpsert: 'tax_ledger_upsert',
  ledgerReverse: 'tax_ledger_reverse',
  counterpartyGstin: 'tax_counterparty_gstin',
} as const;
