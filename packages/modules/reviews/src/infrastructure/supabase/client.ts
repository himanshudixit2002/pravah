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
  neq(column: string, value: unknown): SupabaseFilter;
  in(column: string, values: readonly unknown[]): SupabaseFilter;
  limit(count: number): SupabaseFilter;
  maybeSingle(): PromiseLike<SupabaseResponse>;
}

export interface SupabaseTable {
  select(columns?: string): SupabaseFilter;
}

/**
 * The slice of supabase-js the adapters use: plain RLS reads of three tables and RPCs into the SQL
 * functions. Narrowing the surface keeps the adapters typed without the generated database types
 * (their query-builder generics hit TS2589 when wrapped) and lets tests drive them with a fake.
 */
export interface SupabaseLike {
  from(table: string): SupabaseTable;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<SupabaseResponse>;
}

/**
 * What `asSupabaseLike` accepts: a real `SupabaseClient` (or anything shaped like `SupabaseLike`).
 * The parameter types are `never` on purpose: a real client is assignable without TypeScript
 * instantiating its query-builder generics, which are too deep to compare structurally.
 */
export interface SupabaseClientInput {
  from(relation: never): unknown;
  rpc(fn: never, args?: never): unknown;
}

/**
 * The one place that bridges the real client to `SupabaseLike`, by assertion: `adapters.test.ts`
 * builds the module over a real `createClient(...)` and proves it exposes the chain the adapters use.
 */
export function asSupabaseLike(client: SupabaseClientInput): SupabaseLike {
  return client as SupabaseLike;
}

export const TABLES = {
  reviews: 'reviews',
  replies: 'review_replies',
  aggregates: 'rating_aggregates',
} as const;

export const FUNCTIONS = {
  post: 'reviews_post',
  edit: 'reviews_edit',
  deleteOwn: 'reviews_delete_own',
  reply: 'reviews_reply',
  vote: 'reviews_vote',
  applyModeration: 'reviews_apply_moderation',
  foldMergedCustomers: 'reviews_fold_merged_customers',
  subjectContext: 'reviews_subject_context',
  unusablePhotos: 'reviews_unusable_photos',
  listPublic: 'reviews_list_public',
  getPublic: 'reviews_get_public',
  listMine: 'reviews_list_mine',
  findMine: 'reviews_find_mine',
  listForOrganization: 'reviews_list_for_organization',
} as const;
