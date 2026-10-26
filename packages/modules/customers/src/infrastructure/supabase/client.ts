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
  is(column: string, value: null | boolean): SupabaseFilter;
  order(column: string, options?: { ascending?: boolean }): SupabaseFilter;
  limit(count: number): SupabaseFilter;
  maybeSingle(): PromiseLike<SupabaseResponse>;
}

export interface SupabaseTable {
  select(columns?: string): SupabaseFilter;
  insert(rows: unknown): SupabaseFilter;
  update(values: Record<string, unknown>): SupabaseFilter;
}

/**
 * The slice of supabase-js the adapters use. Narrowing the surface keeps the adapters typed without the
 * generated database types, and lets tests drive them with the store-backed `FakeSupabase`.
 */
export interface SupabaseLike {
  from(table: string): SupabaseTable;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<SupabaseResponse>;
}

/**
 * What `asSupabaseLike` accepts: a real `SupabaseClient` (or anything shaped like `SupabaseLike`). The
 * parameter types are `never` on purpose: a real client is assignable without TypeScript instantiating
 * its query-builder generics, which are too deep to compare structurally (TS2589).
 */
export interface SupabaseClientInput {
  from(relation: never): unknown;
  rpc(fn: never, args?: never): unknown;
}

/**
 * The one place that bridges the real client to `SupabaseLike`, by assertion: `adapters.test.ts` builds
 * the module over a real `createClient(...)` and proves it exposes exactly the chain the adapters use.
 */
export function asSupabaseLike(client: SupabaseClientInput): SupabaseLike {
  return client as SupabaseLike;
}

export const TABLES = {
  customers: 'customers',
  addresses: 'customer_addresses',
  segments: 'customer_segments',
  stats: 'customer_stats',
  balances: 'customer_invoice_balances',
  verifications: 'customer_link_verifications',
  verifiedContacts: 'customer_contacts_verified',
} as const;

export const FUNCTIONS = {
  create: 'customers_create',
  search: 'customers_search',
  findDuplicates: 'customers_find_duplicates',
  upsertImport: 'customers_upsert_import',
  merge: 'customers_merge',
  userIds: 'customers_user_ids',
  segmentPreview: 'customers_segment_preview',
  inSegment: 'customers_in_segment',
  facts: 'customers_facts',
  recordSalesFact: 'customers_record_sales_fact',
  startLink: 'customers_start_link',
  confirmLink: 'customers_confirm_link',
  linkByQr: 'customers_link_by_qr',
  myLinkedBusinesses: 'customers_my_linked_businesses',
} as const;
