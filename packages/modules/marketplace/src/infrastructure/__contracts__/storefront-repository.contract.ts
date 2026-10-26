import { type OrganizationId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { NO_PLAN_FLAGS } from '../../domain/directory-entry';
import { type StorefrontRepository } from '../../domain/ports';
import { Storefront } from '../../domain/storefront';

export interface StorefrontRepositoryFixture {
  readonly storefronts: StorefrontRepository;
  /** An active organization whose listing exists, and its slug. */
  readonly organizationId: OrganizationId;
  readonly slug: string;
  readonly now: Date;
}

/** Every StorefrontRepository adapter: optimistic versions, the listing follows saves, public page. */
export const storefrontRepositoryContract: ContractSuite<StorefrontRepositoryFixture> = (
  factory,
) => {
  it('starts empty, saves version 1 and refuses a stale version', async () => {
    const f = await factory();
    expect(await f.storefronts.find(f.organizationId)).toEqual({ ok: true, value: null });
    const draft = Storefront.initial(f.organizationId, f.now);
    expect(draft.update({ story: 'Since 1998', orderingMode: 'pay_online' }, f.now).ok).toBe(true);
    const saved = await f.storefronts.save(draft, 0, NO_PLAN_FLAGS);
    expect(saved.ok && saved.value.props).toMatchObject({
      version: 1,
      story: 'Since 1998',
      orderingMode: 'pay_online',
    });
    const stale = await f.storefronts.save(draft, 0, NO_PLAN_FLAGS);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const found = await f.storefronts.find(f.organizationId);
    expect(found.ok && found.value?.version).toBe(1);
  });

  it('serves the public page while published and hides it once unpublished', async () => {
    const f = await factory();
    const draft = Storefront.initial(f.organizationId, f.now);
    draft.update({ story: 'Public story' }, f.now);
    await f.storefronts.save(draft, 0, NO_PLAN_FLAGS);
    const page = await f.storefronts.findPublic(f.slug);
    expect(page.ok && page.value?.settings.story).toBe('Public story');
    expect(page.ok && page.value?.business.slug).toBe(f.slug);
    const stored = await f.storefronts.find(f.organizationId);
    if (!stored.ok || stored.value === null) throw new Error('saved storefront missing');
    stored.value.update({ isPublished: false }, f.now);
    await f.storefronts.save(stored.value, 1, NO_PLAN_FLAGS);
    expect(await f.storefronts.findPublic(f.slug)).toEqual({ ok: true, value: null });
  });
};
