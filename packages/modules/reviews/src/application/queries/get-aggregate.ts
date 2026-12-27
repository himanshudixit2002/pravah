import { ok, type AsyncResult } from '@pravah/kernel';
import { type AggregateDto } from '../../contracts/dtos';
import { SubjectInputSchema, type SubjectInput } from '../../contracts/inputs';
import { type ReviewsDeps } from '../deps';
import { toAggregateDto } from '../dto';
import { parseInput } from '../validate';

/** The cached rating of one subject (public): count, average to two decimals, histogram. */
export class GetAggregateQuery {
  constructor(private readonly deps: Pick<ReviewsDeps, 'aggregates'>) {}

  async execute(input: SubjectInput): AsyncResult<AggregateDto> {
    const parsed = parseInput(SubjectInputSchema, input);
    if (!parsed.ok) return parsed;
    const subject = { ...parsed.value, subjectId: parsed.value.subjectId.toLowerCase() };
    const found = await this.deps.aggregates.get(subject);
    if (!found.ok) return found;
    return ok(toAggregateDto(found.value, subject));
  }
}
