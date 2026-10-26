import { CommonErrors, defineError, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import { MarketplaceErrors } from '../../domain/errors';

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
 * The slice of supabase-js the adapters touch, as structural types (the identity-access pattern):
 * adapters are unit-tested with scripted objects, and no query-builder generic is ever instantiated,
 * which is what triggers TS2589 when supabase-js types are wrapped.
 */

export interface OrderOptions {
  readonly ascending?: boolean;
  readonly nullsFirst?: boolean;
}

/** A PostgREST filter chain; every step can be awaited for `{ data, error }`. */
export interface MarketplaceFilterBuilder extends PromiseLike<unknown> {
  select(columns?: string): MarketplaceFilterBuilder;
  eq(column: string, value: unknown): MarketplaceFilterBuilder;
  in(column: string, values: readonly unknown[]): MarketplaceFilterBuilder;
  is(column: string, value: boolean | null): MarketplaceFilterBuilder;
  lte(column: string, value: unknown): MarketplaceFilterBuilder;
  or(filters: string): MarketplaceFilterBuilder;
  order(column: string, options?: OrderOptions): MarketplaceFilterBuilder;
  limit(count: number): MarketplaceFilterBuilder;
  maybeSingle(): PromiseLike<unknown>;
}

export interface UpsertOptions {
  readonly onConflict?: string;
  readonly ignoreDuplicates?: boolean;
}

export interface MarketplaceQueryBuilder {
  select(columns?: string): MarketplaceFilterBuilder;
  insert(values: Record<string, unknown>): MarketplaceFilterBuilder;
  update(values: Record<string, unknown>): MarketplaceFilterBuilder;
  upsert(values: Record<string, unknown>, options?: UpsertOptions): MarketplaceFilterBuilder;
  delete(): MarketplaceFilterBuilder;
}

/** What the adapters call: tables through `from`, SQL functions through `rpc`. */
export interface MarketplaceClientLike {
  from(table: string): MarketplaceQueryBuilder;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<unknown>;
}

/**
 * What the adapters and `createSupabaseMarketplace` accept: a real `SupabaseClient` or a
 * `MarketplaceClientLike`. The parameter types are `never` on purpose, so a real client is
 * assignable without TypeScript comparing its query-builder generics structurally (TS2589).
 */
export interface MarketplaceClient {
  from(relation: never): unknown;
  rpc(fn: never, args?: never): unknown;
}

/**
 * Narrows by assertion; `adapters.test.ts` proves at runtime that a real supabase-js client exposes
 * every step of the chain the adapters use.
 */
export function asMarketplaceClientLike(client: MarketplaceClient): MarketplaceClientLike {
  return client as MarketplaceClientLike;
}

/** Every builder is awaited through this helper so an untyped response never reaches adapter code. */
export async function run(query: PromiseLike<unknown>): Promise<QueryResponse> {
  const response = (await query) as { data?: unknown; error?: PostgrestErrorLike | null };
  return { data: response.data ?? null, error: response.error ?? null };
}

const KNOWN_ERRORS = new Map<
  string,
  (details?: Readonly<Record<string, unknown>>, message?: string) => DomainError
>([...Object.values(CommonErrors), ...Object.values(MarketplaceErrors)].map((f) => [f.code, f]));

/** SQL functions `raise exception 'CODE: message'`; `CODE` alone also works. */
const LEADING_CODE = /^([A-Z][A-Z0-9_]+)(?::\s*(.*))?$/s;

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
  if (error.code === '23505') return CommonErrors.Conflict({ message: error.message });
  if (error.code === '42501') return CommonErrors.Forbidden({ message: error.message });
  if (error.code === '28000') return CommonErrors.Unauthenticated();
  if (error.code === '23514' || error.code === '23502' || error.code === '23503') {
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

/** Runs a query and validates every row. */
export async function many<S extends z.ZodType>(
  query: PromiseLike<unknown>,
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

/** Runs a write whose result is not needed. */
export async function exec(query: PromiseLike<unknown>): Promise<Result<void, DomainError>> {
  const { error } = await run(query);
  return error ? err(mapSupabaseError(error)) : ok();
}

/** Table and function names, so tests and grants reviews read one list. */
export const TABLES = {
  storefronts: 'storefronts',
  directory: 'business_directory',
  products: 'public_products',
  documents: 'search_documents',
  offers: 'live_offers',
  winners: 'winner_ticker',
  ratings: 'business_ratings',
  follows: 'follows',
  announcements: 'announcements',
  recentSearches: 'recent_searches',
} as const;

export const FUNCTIONS = {
  refreshBusiness: 'marketplace_refresh_business',
  refreshStale: 'marketplace_refresh_stale',
  setFeatured: 'marketplace_set_featured',
  saveStorefront: 'marketplace_save_storefront',
  storefrontPublic: 'marketplace_storefront_public',
  listDirectory: 'marketplace_list_directory',
  search: 'marketplace_search',
  suggest: 'marketplace_suggest',
  categoryCounts: 'marketplace_category_counts',
  productPublic: 'marketplace_product_public',
  businessProducts: 'marketplace_business_products',
  sitemap: 'marketplace_sitemap',
  follow: 'marketplace_follow',
  unfollow: 'marketplace_unfollow',
  followerUserIds: 'marketplace_follower_user_ids',
  recordSearch: 'marketplace_record_search',
  publishAnnouncement: 'marketplace_publish_announcement',
  publicAnnouncements: 'marketplace_public_announcements',
  followersFeed: 'marketplace_followers_feed',
  segmentRecipients: 'marketplace_segment_recipients',
  foldCustomers: 'marketplace_fold_customers',
  activateOffer: 'marketplace_activate_offer',
  endOffer: 'marketplace_end_offer',
  recordGrant: 'marketplace_record_grant',
  applyRating: 'marketplace_apply_rating',
} as const;
