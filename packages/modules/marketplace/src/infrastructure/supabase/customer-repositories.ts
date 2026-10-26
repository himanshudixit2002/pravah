import { ok, type AsyncResult, type Page, type PageRequest, type UserId } from '@pravah/kernel';
import {
  type RecentSearch,
  type RecentSearchRepository,
  type SitemapKind,
  type SitemapRow,
  type SitemapSource,
} from '../../domain/ports';
import {
  FUNCTIONS,
  TABLES,
  asMarketplaceClientLike,
  exec,
  many,
  type MarketplaceClient,
  type MarketplaceClientLike,
} from './client';
import { cursorJson, pageFromKeyed } from './paging';
import { RecentSearchRowSchema, SitemapRowSchema } from './rows-content';

/** The signed-in user's recent searches (RLS: owner only; the record function trims to ten). */
export class SupabaseRecentSearchRepository implements RecentSearchRepository {
  private readonly db: MarketplaceClientLike;

  constructor(client: MarketplaceClient) {
    this.db = asMarketplaceClientLike(client);
  }

  record(_userId: UserId, query: string, _at: Date): AsyncResult<void> {
    // marketplace_record_search reads auth.uid() and stamps its own time
    return exec(this.db.rpc(FUNCTIONS.recordSearch, { p_query: query }));
  }

  async list(userId: UserId, limit: number): AsyncResult<RecentSearch[]> {
    const rows = await many(
      this.db
        .from(TABLES.recentSearches)
        .select('query, searched_at')
        .eq('user_id', userId)
        .order('searched_at', { ascending: false })
        .limit(limit),
      RecentSearchRowSchema,
    );
    return rows.ok
      ? ok(rows.value.map((r) => ({ query: r.query, searchedAt: r.searched_at })))
      : rows;
  }

  clear(userId: UserId): AsyncResult<void> {
    return exec(this.db.from(TABLES.recentSearches).delete().eq('user_id', userId));
  }
}

/** Sitemap rows through `marketplace_sitemap` (public, listed businesses only). */
export class SupabaseSitemapSource implements SitemapSource {
  private readonly db: MarketplaceClientLike;

  constructor(client: MarketplaceClient) {
    this.db = asMarketplaceClientLike(client);
  }

  async rows(kind: SitemapKind, _now: Date, page: PageRequest): AsyncResult<Page<SitemapRow>> {
    const rows = await many(
      this.db.rpc(FUNCTIONS.sitemap, {
        p_kind: kind,
        p_limit: page.limit + 1,
        p_cursor: cursorJson(page),
      }),
      SitemapRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromKeyed(
        rows.value.map((r) => ({
          item: { businessSlug: r.business_slug, slug: r.slug, updatedAt: r.updated_at },
          n: r.sort_num,
          t: null,
          id: r.row_id,
        })),
        page.limit,
      ),
    );
  }
}
