import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { SearchInputSchema, type SearchInput, type SearchPageDto } from '../../contracts/directory';
import { resolveSort } from '../../domain/directory-query';
import { type MarketplaceDeps } from '../deps';
import { toSearchHitDto } from '../dto';
import { filtersFromInput, pageFromInput } from '../mappers';
import { parseInput } from '../validate';

/**
 * One search box for businesses, products and offers (typo tolerant, ADR-0014), with the directory
 * filters applied to the owning business. Recording the query is the separate `RecordRecentSearch`.
 */
export class SearchAllQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'search' | 'taxonomy'>) {}

  async execute(input: SearchInput, _ctx: ActorContext): AsyncResult<SearchPageDto> {
    const parsed = parseInput(SearchInputSchema, input);
    if (!parsed.ok) return parsed;
    const taxonomy = await this.deps.taxonomy.list();
    if (!taxonomy.ok) return taxonomy;
    const filters = filtersFromInput(parsed.value, taxonomy.value);
    if (!filters.ok) return filters;
    const sort = resolveSort(parsed.value.sort ?? null, true, filters.value.near);
    if (!sort.ok) return sort;
    const page = await this.deps.search.search({
      query: parsed.value.query,
      kinds: parsed.value.kind === undefined ? [] : [parsed.value.kind],
      filters: filters.value,
      sort: sort.value,
      page: pageFromInput(parsed.value),
    });
    if (!page.ok) return page;
    return ok({ items: page.value.items.map(toSearchHitDto), nextCursor: page.value.nextCursor });
  }
}
