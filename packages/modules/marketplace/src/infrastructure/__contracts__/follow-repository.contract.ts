import { asId, normalizePageRequest, type OrganizationId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type FollowRepository } from '../../domain/ports';

export interface FollowRepositoryFixture {
  readonly follows: FollowRepository;
  /** Two listed businesses and one that is not listed. */
  readonly listedA: OrganizationId;
  readonly listedB: OrganizationId;
  readonly unlisted: OrganizationId;
  readonly now: Date;
}

const USER_1 = asId<'UserId'>('52000000-0000-4000-8000-000000000001');
const USER_2 = asId<'UserId'>('52000000-0000-4000-8000-000000000002');

/** Every FollowRepository adapter: one follow per pair, listed businesses only, newest-first pages. */
export const followRepositoryContract: ContractSuite<FollowRepositoryFixture> = (factory) => {
  it('follows once and unfollows once', async () => {
    const f = await factory();
    expect(await f.follows.follow(USER_1, f.listedA, f.now)).toEqual({ ok: true, value: true });
    expect(await f.follows.follow(USER_1, f.listedA, f.now)).toEqual({ ok: true, value: false });
    expect(await f.follows.isFollowing(USER_1, f.listedA)).toEqual({ ok: true, value: true });
    expect(await f.follows.unfollow(USER_1, f.listedA)).toEqual({ ok: true, value: true });
    expect(await f.follows.unfollow(USER_1, f.listedA)).toEqual({ ok: true, value: false });
    expect(await f.follows.isFollowing(USER_1, f.listedA)).toEqual({ ok: true, value: false });
  });

  it('refuses businesses that are not listed', async () => {
    const f = await factory();
    const result = await f.follows.follow(USER_1, f.unlisted, f.now);
    expect(!result.ok && result.error.code).toBe('MARKETPLACE_BUSINESS_NOT_FOUND');
  });

  it('lists a user follows newest first in keyset pages and answers followers per business', async () => {
    const f = await factory();
    await f.follows.follow(USER_1, f.listedA, f.now);
    await f.follows.follow(USER_1, f.listedB, new Date(f.now.getTime() + 1000));
    await f.follows.follow(USER_2, f.listedA, f.now);
    const first = await f.follows.listForUser(USER_1, normalizePageRequest({ limit: 1 }));
    expect(first.ok && first.value.items.map((x) => x.organizationId)).toEqual([f.listedB]);
    const cursor = first.ok ? (first.value.nextCursor ?? undefined) : undefined;
    const second = await f.follows.listForUser(USER_1, normalizePageRequest({ limit: 1, cursor }));
    expect(second.ok && second.value.items.map((x) => x.organizationId)).toEqual([f.listedA]);
    expect(second.ok && second.value.nextCursor).toBeNull();
    const followers = await f.follows.followerUserIds(f.listedA);
    expect(followers.ok && [...followers.value].sort()).toEqual([USER_1, USER_2].sort());
  });
};
