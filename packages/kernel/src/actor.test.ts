import { describe, expect, it } from 'vitest';
import {
  createActorContext,
  hasBranchAccess,
  hasPermission,
  requireActor,
  requireBranchAccess,
  requireOrganization,
  requirePermission,
  requirePlatformAdmin,
} from './actor';
import { FixedClock } from './clock';
import {
  ensureFeature,
  ensureRemaining,
  requireRemaining,
  unlimitedEntitlements,
  type EntitlementService,
} from './entitlements';
import { asId, type BranchId, type OrganizationId, type UserId } from './ids';
import { noopLogger } from './logger';

const base = { clock: new FixedClock(), logger: noopLogger };
const org = asId<'OrganizationId'>('11111111-1111-4111-8111-111111111111') as OrganizationId;
const user = asId<'UserId'>('22222222-2222-4222-8222-222222222222') as UserId;
const branch = asId<'BranchId'>('33333333-3333-4333-8333-333333333333') as BranchId;

describe('ActorContext', () => {
  it('checks permissions and organization', () => {
    const anon = createActorContext(base);
    expect(requirePermission(anon, 'invoice.issue').ok).toBe(false);
    expect(requireOrganization(anon).ok).toBe(false);
    expect(requireActor(anon).ok).toBe(false);
    const cashier = createActorContext({
      ...base,
      organizationId: org,
      actorId: user,
      permissions: ['pos.use'],
      branchIds: [branch],
      correlationId: 'c1',
    });
    expect(hasPermission(cashier, 'pos.use')).toBe(true);
    expect(requirePermission(cashier, 'pos.use').ok).toBe(true);
    const forbidden = requirePermission(cashier, 'ledger.post');
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.error.code).toBe('FORBIDDEN');
    expect(requireOrganization(cashier)).toEqual({ ok: true, value: org });
    expect(requireActor(cashier)).toEqual({ ok: true, value: user });
    expect(cashier.correlationId).toBe('c1');
    const noOrg = createActorContext({ ...base, actorId: user });
    expect(requireOrganization(noOrg).ok).toBe(false);
  });

  it('checks branch access', () => {
    const scoped = createActorContext({
      ...base,
      actorId: user,
      permissions: new Set(['pos.use']),
      branchIds: [branch],
    });
    expect(hasBranchAccess(scoped, branch)).toBe(true);
    expect(hasBranchAccess(scoped, null)).toBe(true);
    expect(
      hasBranchAccess(scoped, asId<'BranchId'>('44444444-4444-4444-8444-444444444444') as BranchId),
    ).toBe(false);
    expect(
      requireBranchAccess(
        scoped,
        asId<'BranchId'>('44444444-4444-4444-8444-444444444444') as BranchId,
      ).ok,
    ).toBe(false);
    const owner = createActorContext({ ...base, actorId: user, permissions: '*' });
    expect(hasBranchAccess(owner, branch)).toBe(true);
    expect(hasPermission(owner, 'anything')).toBe(true);
  });

  it('checks platform admin', () => {
    expect(requirePlatformAdmin(createActorContext(base)).ok).toBe(false);
    expect(requirePlatformAdmin(createActorContext({ ...base, actorId: user })).ok).toBe(false);
    expect(
      requirePlatformAdmin(createActorContext({ ...base, actorId: user, isPlatformAdmin: true }))
        .ok,
    ).toBe(true);
  });
});

describe('entitlements', () => {
  it('unlimited service allows everything', async () => {
    expect(await unlimitedEntitlements.can(org, 'pos')).toBe(true);
    expect((await ensureFeature(unlimitedEntitlements, org, 'lucky_draws')).ok).toBe(true);
    expect((await ensureRemaining(unlimitedEntitlements, org, 'products', 5)).ok).toBe(true);
  });

  it('limited service produces typed errors', async () => {
    const limited: EntitlementService = {
      can: (_o, f) => Promise.resolve(f === 'coupons'),
      limit: (_o, key) => Promise.resolve({ key, limit: 50, used: 50, remaining: 0 }),
    };
    const feature = await ensureFeature(limited, org, 'vouchers');
    expect(feature.ok).toBe(false);
    if (!feature.ok) expect(feature.error.code).toBe('FEATURE_NOT_IN_PLAN');
    const limit = await ensureRemaining(limited, org, 'products');
    expect(limit.ok).toBe(false);
    if (!limit.ok) expect(limit.error.details).toEqual({ limit: 'products', max: 50, used: 50 });
    expect(requireRemaining({ key: 'staff', limit: 2, used: 1, remaining: 1 }).ok).toBe(true);
    expect(requireRemaining({ key: 'staff', limit: 2, used: 1, remaining: 1 }, 2).ok).toBe(false);
  });
});
