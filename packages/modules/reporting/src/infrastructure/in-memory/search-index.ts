import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type DashboardSearchIndex } from '../../domain/ports';
import { rankHits, type SearchHit, type SearchKind } from '../../domain/search';
import { SIMILARITY_THRESHOLD, SUBSTRING_SCORE, trigramSimilarity } from '../trigram';

export interface SearchDocument {
  readonly organizationId: OrganizationId;
  readonly kind: SearchKind;
  readonly id: string;
  readonly title: string;
  readonly subtitle: string | null;
}

/**
 * Seedable index for tests and demos, scoring like `reporting_search`: pg_trgm similarity over
 * title and subtitle, and a plain substring hit is worth at least `SUBSTRING_SCORE`.
 */
export class InMemorySearchIndex implements DashboardSearchIndex {
  private readonly documents = new Map<string, SearchDocument>();

  add(document: SearchDocument): void {
    this.documents.set(`${document.organizationId}|${document.kind}|${document.id}`, document);
  }

  search(
    organizationId: OrganizationId,
    query: string,
    kinds: readonly SearchKind[],
    limit: number,
  ): AsyncResult<readonly SearchHit[]> {
    const needle = query.toLowerCase();
    const hits: SearchHit[] = [];
    for (const doc of this.documents.values()) {
      if (doc.organizationId !== organizationId || !kinds.includes(doc.kind)) continue;
      const haystacks = [doc.title, doc.subtitle ?? ''];
      const similarity = Math.max(...haystacks.map((text) => trigramSimilarity(text, query)));
      const substring = haystacks.some((text) => text.toLowerCase().includes(needle));
      const score = Math.max(similarity, substring ? SUBSTRING_SCORE : 0);
      if (score >= SIMILARITY_THRESHOLD) {
        hits.push({
          kind: doc.kind,
          id: doc.id,
          title: doc.title,
          subtitle: doc.subtitle,
          score: round(score),
        });
      }
    }
    return Promise.resolve(ok(rankHits(hits, limit)));
  }
}

/** Four decimals, like the `round(..., 4)` in SQL, so both adapters report equal scores. */
function round(score: number): number {
  return Math.round(score * 10_000) / 10_000;
}
