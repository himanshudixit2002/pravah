import { asId, ok, type AsyncResult, type Page } from '@pravah/kernel';
import { pointOrNull } from '../../domain/geo';
import {
  type SearchHit,
  type SearchIndex,
  type SearchRequest,
  type Suggestion,
} from '../../domain/ports';
import { type SearchDocument } from '../../domain/search-document';
import { type DocumentKind } from '../../domain/types';
import {
  FUNCTIONS,
  TABLES,
  asMarketplaceClientLike,
  exec,
  many,
  type MarketplaceClient,
  type MarketplaceClientLike,
} from './client';
import { filterArgs } from './directory';
import { cursorJson, pageFromKeyed } from './paging';
import { SearchHitRowSchema, SuggestionRowSchema, documentToRow } from './rows-content';

/**
 * ADR-0014's index on Postgres: documents in `search_documents` (weighted tsvector + trigram source,
 * generated columns), queries through `marketplace_search` / `marketplace_suggest`. Indexing is a
 * worker write (service role).
 */
export class PostgresSearchIndex implements SearchIndex {
  private readonly db: MarketplaceClientLike;

  constructor(client: MarketplaceClient) {
    this.db = asMarketplaceClientLike(client);
  }

  index(document: SearchDocument): AsyncResult<void> {
    return exec(
      this.db.from(TABLES.documents).upsert(documentToRow(document), { onConflict: 'kind,ref_id' }),
    );
  }

  remove(kind: DocumentKind, refId: string): AsyncResult<void> {
    return exec(this.db.from(TABLES.documents).delete().eq('kind', kind).eq('ref_id', refId));
  }

  async search(request: SearchRequest): AsyncResult<Page<SearchHit>> {
    const rows = await many(
      this.db.rpc(FUNCTIONS.search, {
        p_query: request.query,
        p_kinds: request.kinds.length === 0 ? null : request.kinds,
        ...filterArgs(request.filters),
        p_sort: request.sort,
        p_limit: request.page.limit + 1,
        p_cursor: cursorJson(request.page),
      }),
      SearchHitRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromKeyed(
        rows.value.map((r) => ({
          item: {
            document: {
              kind: r.kind,
              refId: r.ref_id,
              organizationId: asId<'OrganizationId'>(r.organization_id),
              title: r.title,
              body: r.body,
              tags: r.tags,
              slug: r.slug,
              categoryKey: r.category_key,
              location: pointOrNull(r.latitude, r.longitude),
              updatedAt: r.updated_at,
            },
            businessSlug: r.business_slug,
            businessName: r.business_name,
            score: r.score,
            distanceKm: r.distance_km,
          },
          n: r.sort_num,
          t: r.sort_text,
          id: r.row_key,
        })),
        request.page.limit,
      ),
    );
  }

  async suggest(prefix: string, limit: number): AsyncResult<Suggestion[]> {
    const rows = await many(
      this.db.rpc(FUNCTIONS.suggest, { p_prefix: prefix, p_limit: limit }),
      SuggestionRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      rows.value.map((r) => ({
        kind: r.kind,
        refId: r.ref_id,
        organizationId: asId<'OrganizationId'>(r.organization_id),
        title: r.title,
        businessSlug: r.business_slug,
        slug: r.slug,
      })),
    );
  }
}
