import { ok, type AsyncResult } from '@pravah/kernel';
import { type AggregateDto } from '../../contracts/dtos';
import { GetAggregatesInputSchema, type GetAggregatesInput } from '../../contracts/inputs';
import { type ReviewsDeps } from '../deps';
import { toAggregateDto } from '../dto';
import { parseInput } from '../validate';

/**
 * The cached ratings of many subjects of one type at once (product grids), in the order asked;
 * subjects without reviews come back as empty aggregates.
 */
export class GetAggregatesQuery {
  constructor(private readonly deps: Pick<ReviewsDeps, 'aggregates'>) {}

  async execute(input: GetAggregatesInput): AsyncResult<AggregateDto[]> {
    const parsed = parseInput(GetAggregatesInputSchema, input);
    if (!parsed.ok) return parsed;
    const { subjectType } = parsed.value;
    const ids = [...new Set(parsed.value.subjectIds.map((id) => id.toLowerCase()))];
    const found = await this.deps.aggregates.list(subjectType, ids);
    if (!found.ok) return found;
    const byId = new Map(found.value.map((a) => [a.subjectId, a]));
    return ok(
      ids.map((subjectId) =>
        toAggregateDto(byId.get(subjectId) ?? null, { subjectType, subjectId }),
      ),
    );
  }
}
