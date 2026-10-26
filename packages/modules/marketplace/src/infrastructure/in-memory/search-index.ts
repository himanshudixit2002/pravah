import { ok, type AsyncResult, type Page } from '@pravah/kernel';
import { type DirectoryEntry } from '../../domain/directory-entry';
import { NO_FILTERS, matchesFilters, sortKeyOf, type SortKey } from '../../domain/directory-query';
import { haversineKm, roundKm } from '../../domain/geo';
import {
  type SearchHit,
  type SearchIndex,
  type SearchRequest,
  type Suggestion,
} from '../../domain/ports';
import { type SearchDocument } from '../../domain/search-document';
import { scoreText, suggestionRank } from '../../domain/search-text';
import { type DirectorySort, type DocumentKind } from '../../domain/types';
import { keysetPage, type Keyed } from './paging';
import { documentKey, type InMemoryMarketplaceStore } from './store';

/**
 * ADR-0014's index in memory: simple scoring (exact, prefix, word prefixes) with typo tolerance by
 * bigram similarity, business filters from the directory rows, the same cursors as Postgres.
 */
export class InMemorySearchIndex implements SearchIndex {
  constructor(private readonly store: InMemoryMarketplaceStore) {}

  index(document: SearchDocument): AsyncResult<void> {
    this.store.documents.set(documentKey(document.kind, document.refId), document);
    return Promise.resolve(ok());
  }

  remove(kind: DocumentKind, refId: string): AsyncResult<void> {
    this.store.documents.delete(documentKey(kind, refId));
    return Promise.resolve(ok());
  }

  search(request: SearchRequest): AsyncResult<Page<SearchHit>> {
    const now = this.store.clock.now();
    const businessFilters = { ...request.filters, near: null };
    const radius = request.filters.near?.radiusKm ?? null;
    const rows: Keyed<SearchHit>[] = [];
    for (const doc of this.store.documents.values()) {
      if (request.kinds.length > 0 && !request.kinds.includes(doc.kind)) continue;
      const business = this.store.directory.get(doc.organizationId);
      if (business === undefined || !matchesFilters(business, businessFilters, now)) continue;
      const score = request.query === null ? 0 : scoreText(request.query, doc);
      if (request.query !== null && score === 0) continue;
      const distanceKm =
        request.filters.near === null || doc.location === null
          ? null
          : roundKm(haversineKm(request.filters.near.point, doc.location));
      if (radius !== null && (distanceKm === null || distanceKm > radius)) continue;
      if (request.sort === 'distance' && distanceKm === null) continue;
      rows.push({
        item: {
          document: doc,
          businessSlug: business.slug,
          businessName: business.displayName,
          score,
          distanceKm,
        },
        key: documentSortKey(request.sort, doc, business, distanceKm, score),
        id: `${doc.kind}:${doc.refId}`,
      });
    }
    const page = keysetPage(rows, request.sort, request.page);
    return Promise.resolve(
      ok({ items: page.items.map((r) => r.item), nextCursor: page.nextCursor }),
    );
  }

  suggest(prefix: string, limit: number): AsyncResult<Suggestion[]> {
    const now = this.store.clock.now();
    const ranked: { suggestion: Suggestion; rank: number }[] = [];
    for (const doc of this.store.documents.values()) {
      const business = this.store.directory.get(doc.organizationId);
      if (business === undefined || !matchesFilters(business, NO_FILTERS, now)) continue;
      const rank = suggestionRank(prefix, doc.title);
      if (rank === null) continue;
      ranked.push({
        rank,
        suggestion: {
          kind: doc.kind,
          refId: doc.refId,
          organizationId: doc.organizationId,
          title: doc.title,
          businessSlug: business.slug,
          slug: doc.slug,
        },
      });
    }
    ranked.sort(
      (a, b) =>
        a.rank - b.rank ||
        a.suggestion.title.length - b.suggestion.title.length ||
        a.suggestion.title.localeCompare(b.suggestion.title) ||
        a.suggestion.refId.localeCompare(b.suggestion.refId),
    );
    const seen = new Set<string>();
    const out: Suggestion[] = [];
    for (const { suggestion } of ranked) {
      const key = `${suggestion.kind}:${suggestion.title.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(suggestion);
      if (out.length >= limit) break;
    }
    return Promise.resolve(ok(out));
  }
}

/**
 * Documents sort by their own title and freshness for `name` / `newest`, by the owning business
 * for `featured` / `rating` (mirrored by `marketplace_search`).
 */
export function documentSortKey(
  sort: DirectorySort,
  doc: SearchDocument,
  business: DirectoryEntry,
  distanceKm: number | null,
  score: number,
): SortKey {
  if (sort === 'name') return { n: null, t: doc.title.toLowerCase() };
  if (sort === 'newest') return { n: doc.updatedAt.getTime(), t: null };
  return sortKeyOf(sort, business, distanceKm, score);
}
