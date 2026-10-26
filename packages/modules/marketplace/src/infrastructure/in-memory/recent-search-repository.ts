import { ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { type RecentSearch, type RecentSearchRepository } from '../../domain/ports';
import { normalizeText } from '../../domain/search-text';
import { MARKETPLACE_LIMITS } from '../../domain/types';
import { type InMemoryMarketplaceStore } from './store';

/** Newest ten per user; a repeated query (after normalisation) moves to the top. */
export class InMemoryRecentSearchRepository implements RecentSearchRepository {
  constructor(private readonly store: InMemoryMarketplaceStore) {}

  record(userId: UserId, query: string, at: Date): AsyncResult<void> {
    const text = query.trim().replace(/\s+/g, ' ');
    const key = normalizeText(text);
    if (key.length === 0) return Promise.resolve(ok());
    const kept = (this.store.recentSearches.get(userId) ?? []).filter(
      (r) => normalizeText(r.query) !== key,
    );
    this.store.recentSearches.set(
      userId,
      [{ query: text, searchedAt: at }, ...kept].slice(0, MARKETPLACE_LIMITS.recentSearchesKept),
    );
    return Promise.resolve(ok());
  }

  list(userId: UserId, limit: number): AsyncResult<RecentSearch[]> {
    return Promise.resolve(ok((this.store.recentSearches.get(userId) ?? []).slice(0, limit)));
  }

  clear(userId: UserId): AsyncResult<void> {
    this.store.recentSearches.delete(userId);
    return Promise.resolve(ok());
  }
}
