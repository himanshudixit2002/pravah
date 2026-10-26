import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type EmptyInput } from '../../contracts/common';
import { type CategoryDto } from '../../contracts/directory';
import { type MarketplaceDeps } from '../deps';
import { categoriesWithCounts } from './categories';

/** The category browser: the platform taxonomy with listed-business counts. */
export class ListCategoriesQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'directoryRead' | 'taxonomy'>) {}

  async execute(_input: EmptyInput, _ctx: ActorContext): AsyncResult<CategoryDto[]> {
    const nodes = await this.deps.taxonomy.list();
    if (!nodes.ok) return nodes;
    return categoriesWithCounts(this.deps.directoryRead, nodes.value);
  }
}
