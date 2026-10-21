import { asId, type UserId } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { REQUIRED_ONBOARDING_STEP_KEYS } from '../domain/onboarding';
import { createOrganizationsTestKit, type OrganizationsTestKit } from '../infrastructure/test-kit';

describe('queries', () => {
  let kit: OrganizationsTestKit;
  beforeEach(() => {
    kit = createOrganizationsTestKit();
  });

  it('getOrganization and getOrganizationBySlug respect membership', async () => {
    const org = await kit.seedOrganization();
    const mine = await kit.module.queries.getOrganization.execute(org.ownerCtx);
    expect(mine.ok && mine.value.slug).toBe('chai-point');
    const bySlug = await kit.module.queries.getOrganizationBySlug.execute(
      { slug: 'CHAI-POINT' },
      kit.userContext(org.ownerUserId),
    );
    expect(bySlug.ok && bySlug.value.id).toBe(org.organizationId);
    const stranger = await kit.module.queries.getOrganizationBySlug.execute(
      { slug: 'chai-point' },
      kit.userContext(kit.newUser()),
    );
    expect(!stranger.ok && stranger.error.code).toBe('FORBIDDEN');
    const admin = await kit.module.queries.getOrganizationBySlug.execute(
      { slug: 'chai-point' },
      kit.platformAdminContext(),
    );
    expect(admin.ok).toBe(true);
    const missing = await kit.module.queries.getOrganizationBySlug.execute(
      { slug: 'nope' },
      kit.userContext(org.ownerUserId),
    );
    expect(!missing.ok && missing.error.code).toBe('ORG_NOT_FOUND');
    const anon = await kit.module.queries.getOrganizationBySlug.execute(
      { slug: 'chai-point' },
      { ...kit.userContext(org.ownerUserId), actorId: null },
    );
    expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
    const suspended = kit.addMember(org.organizationId, 'viewer');
    const row = kit.db.memberships.get(suspended.id);
    if (!row) throw new Error('setup');
    kit.db.memberships.set(suspended.id, { ...row, status: 'suspended' });
    const blocked = await kit.module.queries.getOrganizationBySlug.execute(
      { slug: 'chai-point' },
      kit.userContext(suspended.userId),
    );
    expect(!blocked.ok && blocked.error.code).toBe('FORBIDDEN');
  });

  it('listMyOrganizations powers the switcher', async () => {
    const owner = kit.newUser();
    const a = await kit.seedOrganization('shop-a', owner);
    const b = await kit.seedOrganization('shop-b', owner);
    const other = await kit.seedOrganization('shop-c');
    kit.addMember(other.organizationId, 'accountant', owner);
    const list = await kit.module.queries.listMyOrganizations.execute(kit.userContext(owner));
    expect(list.ok && list.value.map((s) => [s.slug, s.roleKey])).toEqual([
      ['shop-a', 'owner'],
      ['shop-b', 'owner'],
      ['shop-c', 'accountant'],
    ]);
    expect(list.ok && list.value[0]?.organizationId).toBe(a.organizationId);
    expect(list.ok && list.value[1]?.membershipId).toBeDefined();
    expect(b.slug).toBe('shop-b');
    const none = await kit.module.queries.listMyOrganizations.execute(
      kit.userContext(kit.newUser()),
    );
    expect(none).toEqual({ ok: true, value: [] });
    const anon = await kit.module.queries.listMyOrganizations.execute({
      ...kit.userContext(owner),
      actorId: null,
    });
    expect(anon.ok).toBe(false);
  });

  it('getSettings falls back to defaults when no row exists', async () => {
    const org = await kit.seedOrganization();
    kit.db.settings.delete(org.organizationId);
    const settings = await kit.module.queries.getSettings.execute(org.ownerCtx);
    expect(settings.ok && settings.value.version).toBe(0);
    expect(settings.ok && settings.value.documentSeries.invoice.prefix).toBe('INV');
    const seeded = await kit.module.useCases.updateSettings.execute(
      { section: 'fiscal', expectedVersion: 0, value: { startMonth: 1 } },
      org.ownerCtx,
    );
    expect(seeded.ok && seeded.value.version).toBe(1);
    const noOrg = await kit.module.queries.getSettings.execute(kit.userContext(org.ownerUserId));
    expect(noOrg.ok).toBe(false);
  });

  it('getPublicProfile exposes only active organizations and public fields', async () => {
    const org = await kit.seedOrganization();
    const hidden = await kit.module.queries.getPublicProfile.execute({ slug: 'chai-point' });
    expect(!hidden.ok && hidden.error.code).toBe('ORG_NOT_FOUND');
    for (const key of REQUIRED_ONBOARDING_STEP_KEYS) {
      await kit.module.useCases.completeOnboardingStep.execute({ stepKey: key }, org.ownerCtx);
    }
    await kit.module.useCases.updateProfile.execute(
      { expectedVersion: 2, story: 'Since 1998', contact: { whatsapp: '+919876543210' } },
      org.ownerCtx,
    );
    await kit.module.useCases.updateSettings.execute(
      {
        section: 'delivery',
        expectedVersion: 1,
        value: {
          mode: 'pay_online',
          serviceAreas: ['400053'],
          deliveryFeeMinor: 4000,
          minimumOrderMinor: 0,
          currency: 'INR',
        },
      },
      org.ownerCtx,
    );
    const profile = await kit.module.queries.getPublicProfile.execute({ slug: 'Chai-Point' });
    expect(profile.ok).toBe(true);
    if (!profile.ok) return;
    expect(profile.value).toMatchObject({
      slug: 'chai-point',
      story: 'Since 1998',
      isVerified: false,
      delivery: { mode: 'pay_online' },
    });
    expect(profile.value.contact.whatsapp).toBe('+919876543210');
    expect(profile.value.branches.map((b) => b.code)).toEqual(['MAIN']);
    expect(Object.keys(profile.value)).not.toContain('gstin');
    const invalid = await kit.module.queries.getPublicProfile.execute({ slug: '' });
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
  });

  it('resolveMembership returns what buildActorContext needs', async () => {
    const org = await kit.seedOrganization();
    const owner = await kit.module.queries.resolveMembership.execute(
      org.ownerUserId,
      org.organizationId,
    );
    expect(owner.ok && owner.value).toEqual({
      membershipId: org.ownerMembershipId,
      roleKey: 'owner',
      permissions: '*',
      branchIds: null,
      status: 'active',
    });
    const cashier = kit.addMember(org.organizationId, 'cashier', undefined, [org.defaultBranchId]);
    const resolved = await kit.module.resolveMembership(cashier.userId, org.organizationId);
    expect(resolved.ok && resolved.value?.permissions).toEqual([
      'customer.manage',
      'customer.view',
      'file.upload',
      'inventory.view',
      'invoice.create',
      'invoice.issue',
      'invoice.view',
      'order.manage',
      'order.view',
      'payment.record',
      'pos.use',
      'product.view',
      'voucher.redeem',
    ]);
    expect(resolved.ok && resolved.value?.branchIds).toEqual([org.defaultBranchId]);
    const nobody = asId<'UserId'>('00000000-0000-4000-8000-0000000000ff') as UserId;
    expect(await kit.module.resolveMembership(nobody, org.organizationId)).toEqual({
      ok: true,
      value: null,
    });
  });
});
