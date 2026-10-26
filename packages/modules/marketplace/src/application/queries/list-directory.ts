import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListDirectoryInputSchema,
  type DirectoryPageDto,
  type ListDirectoryInput,
} from '../../contracts/directory';
import { resolveSort } from '../../domain/directory-query';
import { type MarketplaceDeps } from '../deps';
import { toBusinessCardDto } from '../dto';
import { filtersFromInput, pageFromInput } from '../mappers';
import { parseInput } from '../validate';

/**
 * The business directory: filters (category with its sub-categories, distance, city, open now,
 * offers, verified, rating), sorting and keyset pages for infinite scroll.
 */
export class ListDirectoryQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'directoryRead' | 'taxonomy'>) {}

  async execute(input: ListDirectoryInput, ctx: ActorContext): AsyncResult<DirectoryPageDto> {
    const parsed = parseInput(ListDirectoryInputSchema, input);
    if (!parsed.ok) return parsed;
    const taxonomy = await this.deps.taxonomy.list();
    if (!taxonomy.ok) return taxonomy;
    const filters = filtersFromInput(parsed.value, taxonomy.value);
    if (!filters.ok) return filters;
    const sort = resolveSort(parsed.value.sort ?? null, false, filters.value.near);
    if (!sort.ok) return sort;
    const page = await this.deps.directoryRead.list({
      filters: filters.value,
      sort: sort.value,
      page: pageFromInput(parsed.value),
    });
    if (!page.ok) return page;
    const now = ctx.clock.now();
    return ok({
      items: page.value.items.map((hit) => toBusinessCardDto(hit.entry, now, hit.distanceKm)),
      nextCursor: page.value.nextCursor,
    });
  }
}
