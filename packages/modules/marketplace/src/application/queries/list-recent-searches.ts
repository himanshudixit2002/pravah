import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type EmptyInput } from '../../contracts/common';
import { type RecentSearchDto } from '../../contracts/directory';
import { MARKETPLACE_LIMITS } from '../../domain/types';
import { type MarketplaceDeps } from '../deps';

/** The signed-in user's recent searches, newest first. */
export class ListRecentSearchesQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'recentSearches'>) {}

  async execute(_input: EmptyInput, ctx: ActorContext): AsyncResult<RecentSearchDto[]> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const found = await this.deps.recentSearches.list(
      user.value,
      MARKETPLACE_LIMITS.recentSearchesKept,
    );
    if (!found.ok) return found;
    return ok(found.value.map((r) => ({ query: r.query, searchedAt: r.searchedAt.toISOString() })));
  }
}
