import { requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { EmptyInputSchema, type EmptyInput } from '../contracts/common';
import { type MarketplaceDeps } from './deps';
import { parseInput } from './validate';

/** Forgets every recent search of the signed-in user. */
export class ClearRecentSearchesUseCase {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'recentSearches'>) {}

  async execute(input: EmptyInput, ctx: ActorContext): AsyncResult<void> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(EmptyInputSchema, input);
    if (!parsed.ok) return parsed;
    return this.deps.recentSearches.clear(user.value);
  }
}
