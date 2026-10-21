import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  SuggestHsnInputSchema,
  toHsnEntryDto,
  type HsnEntryDto,
  type SuggestHsnInput,
} from '../contracts/rates';
import { type HsnRepository } from '../domain/ports';
import { parseInput } from './support';

export interface SuggestHsnDeps {
  readonly hsn: HsnRepository;
}

/** Type-ahead over the HSN/SAC master by code or description. Public reference data. */
export class SuggestHsnQuery {
  constructor(private readonly deps: SuggestHsnDeps) {}

  async execute(input: SuggestHsnInput, _ctx: ActorContext): AsyncResult<readonly HsnEntryDto[]> {
    const parsed = parseInput(SuggestHsnInputSchema, input);
    if (!parsed.ok) return parsed;
    if (parsed.value.query.trim() === '') return ok([]);
    const found = await this.deps.hsn.suggest(parsed.value.query, parsed.value.limit);
    if (!found.ok) return found;
    return ok(found.value.map(toHsnEntryDto));
  }
}
