import {
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import { MarketplaceErrors } from '../../domain/errors';
import { type FollowedBusiness, type FollowRepository } from '../../domain/ports';
import { keysetPage, mapPage, timeKey } from './paging';
import { followKey, type InMemoryMarketplaceStore } from './store';

/** Follows in memory; the follower count on the directory row moves with each change, as in SQL. */
export class InMemoryFollowRepository implements FollowRepository {
  constructor(private readonly store: InMemoryMarketplaceStore) {}

  follow(userId: UserId, organizationId: OrganizationId, at: Date): AsyncResult<boolean> {
    if (this.store.listedEntry(organizationId) === null) {
      return Promise.resolve(err(MarketplaceErrors.BusinessNotFound({ organizationId })));
    }
    const key = followKey(userId, organizationId);
    if (this.store.follows.has(key)) return Promise.resolve(ok(false));
    this.store.follows.set(key, { userId, organizationId, followedAt: at });
    this.store.patchEntry(organizationId, {
      followerCount: this.store.followerCount(organizationId),
    });
    return Promise.resolve(ok(true));
  }

  unfollow(userId: UserId, organizationId: OrganizationId): AsyncResult<boolean> {
    const removed = this.store.follows.delete(followKey(userId, organizationId));
    if (removed)
      this.store.patchEntry(organizationId, {
        followerCount: this.store.followerCount(organizationId),
      });
    return Promise.resolve(ok(removed));
  }

  isFollowing(userId: UserId, organizationId: OrganizationId): AsyncResult<boolean> {
    return Promise.resolve(ok(this.store.follows.has(followKey(userId, organizationId))));
  }

  listForUser(userId: UserId, page: PageRequest): AsyncResult<Page<FollowedBusiness>> {
    const rows = [...this.store.follows.values()]
      .filter((f) => f.userId === userId)
      .map((f) => ({
        item: { organizationId: f.organizationId, followedAt: f.followedAt },
        key: timeKey(f.followedAt),
        id: f.organizationId,
      }));
    return Promise.resolve(ok(mapPage(keysetPage(rows, 'newest', page), (f) => f)));
  }

  followerUserIds(organizationId: OrganizationId): AsyncResult<UserId[]> {
    return Promise.resolve(
      ok(
        [...this.store.follows.values()]
          .filter((f) => f.organizationId === organizationId)
          .map((f) => f.userId),
      ),
    );
  }
}
