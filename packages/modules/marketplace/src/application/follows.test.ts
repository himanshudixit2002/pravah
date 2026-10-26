import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { ORG_A, ORG_B, aProfile } from '../domain/testing/fixtures';
import { KIT_CUSTOMER, createMarketplaceTestKit } from '../infrastructure/test-kit';

const OTHER_CUSTOMER = asId<'UserId'>('dddddddd-0000-4000-8000-000000000002');

async function setup() {
  const kit = createMarketplaceTestKit();
  await kit.seedBusiness(aProfile());
  await kit.seedBusiness(
    aProfile({ organizationId: ORG_B, slug: 'sweet-tooth', displayName: 'Sweet Tooth' }),
  );
  return kit;
}

describe('FollowBusiness / UnfollowBusiness', () => {
  it('follows once, raising BusinessFollowed only for a new follow', async () => {
    const kit = await setup();
    const first = await kit.module.useCases.followBusiness.execute(
      { organizationId: ORG_A },
      kit.customer(),
    );
    expect(first).toEqual({
      ok: true,
      value: { organizationId: ORG_A, following: true, changed: true },
    });
    const again = await kit.module.useCases.followBusiness.execute(
      { organizationId: ORG_A },
      kit.customer(),
    );
    expect(again.ok && again.value.changed).toBe(false);
    expect(kit.bus.ofName('BusinessFollowed').map((e) => e.payload)).toEqual([
      { organizationId: ORG_A, userId: KIT_CUSTOMER },
    ]);
    expect(kit.store.directory.get(ORG_A)?.followerCount).toBe(1);
  });

  it('unfollows once, raising BusinessUnfollowed only when a follow existed', async () => {
    const kit = await setup();
    await kit.module.useCases.followBusiness.execute({ organizationId: ORG_A }, kit.customer());
    const removed = await kit.module.useCases.unfollowBusiness.execute(
      { organizationId: ORG_A },
      kit.customer(),
    );
    expect(removed.ok && removed.value).toEqual({
      organizationId: ORG_A,
      following: false,
      changed: true,
    });
    const twice = await kit.module.useCases.unfollowBusiness.execute(
      { organizationId: ORG_A },
      kit.customer(),
    );
    expect(twice.ok && twice.value.changed).toBe(false);
    expect(kit.bus.ofName('BusinessUnfollowed')).toHaveLength(1);
    expect(kit.store.directory.get(ORG_A)?.followerCount).toBe(0);
  });

  it('refuses anonymous visitors, bad ids and unlisted businesses', async () => {
    const kit = await setup();
    const anonymous = await kit.module.useCases.followBusiness.execute(
      { organizationId: ORG_A },
      kit.anonymous(),
    );
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    const bad = await kit.module.useCases.followBusiness.execute(
      { organizationId: 'nope' },
      kit.customer(),
    );
    expect(!bad.ok && bad.error.code).toBe('VALIDATION_FAILED');
    const unknown = await kit.module.useCases.followBusiness.execute(
      { organizationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' },
      kit.customer(),
    );
    expect(!unknown.ok && unknown.error.code).toBe('MARKETPLACE_BUSINESS_NOT_FOUND');
    const unfollowAnonymous = await kit.module.useCases.unfollowBusiness.execute(
      { organizationId: ORG_A },
      kit.anonymous(),
    );
    expect(unfollowAnonymous.ok).toBe(false);
  });
});

describe('ListFollowing and the follower lookup', () => {
  it('lists followed businesses newest first with keyset pages', async () => {
    const kit = await setup();
    await kit.module.useCases.followBusiness.execute({ organizationId: ORG_A }, kit.customer());
    kit.clock.advance(60_000);
    await kit.module.useCases.followBusiness.execute({ organizationId: ORG_B }, kit.customer());
    const first = await kit.module.queries.listFollowing.execute({ limit: 1 }, kit.customer());
    expect(first.ok && first.value.items.map((b) => b.slug)).toEqual(['sweet-tooth']);
    const cursor = first.ok ? first.value.nextCursor : null;
    expect(cursor).not.toBeNull();
    const second = await kit.module.queries.listFollowing.execute(
      { limit: 1, cursor: cursor ?? undefined },
      kit.customer(),
    );
    expect(second.ok && second.value.items.map((b) => b.slug)).toEqual(['chai-point']);
    expect(second.ok && second.value.nextCursor).toBeNull();
    const anonymous = await kit.module.queries.listFollowing.execute({}, kit.anonymous());
    expect(anonymous.ok).toBe(false);
  });

  it('hides businesses that left the marketplace and answers notifications with every follower', async () => {
    const kit = await setup();
    await kit.module.useCases.followBusiness.execute({ organizationId: ORG_A }, kit.customer());
    await kit.module.useCases.followBusiness.execute(
      { organizationId: ORG_A },
      kit.customer(OTHER_CUSTOMER),
    );
    const followers = await kit.module.followerLookup.findFollowerUserIds(ORG_A);
    expect(followers.ok && [...followers.value].sort()).toEqual(
      [KIT_CUSTOMER, OTHER_CUSTOMER].sort(),
    );
    await kit.seedBusiness(aProfile({ status: 'suspended' }));
    const listed = await kit.module.queries.listFollowing.execute({}, kit.customer());
    expect(listed.ok && listed.value.items).toEqual([]);
  });
});
