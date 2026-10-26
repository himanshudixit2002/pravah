import {
  hasPermission,
  ok,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import {
  DashboardSearchInputSchema,
  type DashboardSearchDto,
  type DashboardSearchInput,
} from '../../contracts/analytics';
import { SEARCH_KINDS, SEARCH_KIND_PERMISSIONS, normalizeSearchQuery } from '../../domain/search';
import { type ReportingDeps } from '../deps';
import { parseInput } from '../validate';

/**
 * Command palette search across invoices, customers, products and campaigns of the current
 * organization. Each kind needs its own view permission; a member without any gets no hits
 * rather than an error. `reporting_search` re-checks every permission in SQL.
 */
export class DashboardSearchQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'search'>) {}

  async execute(input: DashboardSearchInput, ctx: ActorContext): AsyncResult<DashboardSearchDto> {
    const org = requireOrganization(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(DashboardSearchInputSchema, input);
    if (!parsed.ok) return parsed;
    const query = normalizeSearchQuery(parsed.value.q);
    if (!query.ok) return query;
    const requested = parsed.value.kinds ?? SEARCH_KINDS;
    const kinds = SEARCH_KINDS.filter(
      (kind) => requested.includes(kind) && hasPermission(ctx, SEARCH_KIND_PERMISSIONS[kind]),
    );
    if (kinds.length === 0) return ok({ query: query.value, hits: [] });
    const hits = await this.deps.search.search(org.value, query.value, kinds, parsed.value.limit);
    if (!hits.ok) return hits;
    return ok({ query: query.value, hits: hits.value.map((hit) => ({ ...hit })) });
  }
}
