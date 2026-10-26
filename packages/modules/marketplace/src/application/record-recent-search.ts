import { requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RecordRecentSearchInputSchema,
  type RecordRecentSearchInput,
} from '../contracts/directory';
import { type MarketplaceDeps } from './deps';
import { parseInput } from './validate';

/** Remembers a query for the signed-in user (newest ten kept, repeated queries move to the top). */
export class RecordRecentSearchUseCase {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'recentSearches'>) {}

  async execute(input: RecordRecentSearchInput, ctx: ActorContext): AsyncResult<void> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(RecordRecentSearchInputSchema, input);
    if (!parsed.ok) return parsed;
    return this.deps.recentSearches.record(user.value, parsed.value.query, ctx.clock.now());
  }
}
