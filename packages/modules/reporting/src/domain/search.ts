import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { ReportingErrors } from './errors';

/** What the dashboard command palette finds, each kind guarded by its own view permission. */
export const SEARCH_KINDS = ['invoice', 'customer', 'product', 'campaign'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

/** The permission a member needs to see hits of each kind (mirrored in `reporting_search`). */
export const SEARCH_KIND_PERMISSIONS: Readonly<Record<SearchKind, string>> = {
  invoice: 'invoice.view',
  customer: 'customer.view',
  product: 'product.view',
  campaign: 'campaign.view',
};

export interface SearchHit {
  readonly kind: SearchKind;
  readonly id: string;
  readonly title: string;
  readonly subtitle: string | null;
  /** pg_trgm-style similarity in [0, 1]; substring hits score at least 0.5. */
  readonly score: number;
}

export const SEARCH_QUERY_MIN = 2;
export const SEARCH_QUERY_MAX = 100;
export const SEARCH_DEFAULT_LIMIT = 20;
export const SEARCH_MAX_LIMIT = 50;

/** Trims, collapses whitespace and bounds the length. */
export function normalizeSearchQuery(raw: string): Result<string, DomainError> {
  const query = raw.replace(/\s+/g, ' ').trim();
  if (query.length < SEARCH_QUERY_MIN || query.length > SEARCH_QUERY_MAX) {
    return err(ReportingErrors.SearchQueryInvalid({ length: query.length }));
  }
  return ok(query);
}

/** Best first; equal scores by kind then title so the order is stable across adapters. */
export function rankHits(hits: readonly SearchHit[], limit: number): SearchHit[] {
  return [...hits]
    .sort(
      (a, b) =>
        b.score - a.score ||
        SEARCH_KINDS.indexOf(a.kind) - SEARCH_KINDS.indexOf(b.kind) ||
        a.title.localeCompare(b.title) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, limit);
}
