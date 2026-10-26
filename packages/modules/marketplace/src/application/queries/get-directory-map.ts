import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  DirectoryMapInputSchema,
  type DirectoryMapInput,
  type MapPointDto,
} from '../../contracts/directory';
import { type MarketplaceDeps } from '../deps';
import { toMapPointDto } from '../dto';
import { filtersFromInput } from '../mappers';
import { parseInput } from '../validate';

export const DEFAULT_MAP_POINTS = 200;

/** Light points for the directory's map view (same filters as the list, located businesses only). */
export class GetDirectoryMapQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'directoryRead' | 'taxonomy'>) {}

  async execute(input: DirectoryMapInput, _ctx: ActorContext): AsyncResult<MapPointDto[]> {
    const parsed = parseInput(DirectoryMapInputSchema, input);
    if (!parsed.ok) return parsed;
    const taxonomy = await this.deps.taxonomy.list();
    if (!taxonomy.ok) return taxonomy;
    const filters = filtersFromInput(parsed.value, taxonomy.value);
    if (!filters.ok) return filters;
    const points = await this.deps.directoryRead.mapPoints(
      filters.value,
      parsed.value.limit ?? DEFAULT_MAP_POINTS,
    );
    if (!points.ok) return points;
    return ok(points.value.map(toMapPointDto));
  }
}
