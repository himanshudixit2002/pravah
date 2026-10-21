import {
  CommonErrors,
  FixedClock,
  MemoryLogger,
  hasPermission,
  requirePermission,
  type BranchId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { type AuthSession } from '../domain/auth';
import { requireSelfOrPlatformAdmin, requireServiceRole } from './access';
import { buildActorContext, type MembershipSnapshot } from './build-actor-context';

const USER = 'aaaaaaaa-0000-4000-8000-000000000001' as UserId;
const ORG = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' as OrganizationId;
const BRANCH = 'aaaaaaaa-0000-4000-8000-00000000b001' as BranchId;

const session: AuthSession = {
  sessionId: 'sess-1',
  accessToken: 'a',
  refreshToken: 'r',
  expiresAt: null,
  user: {
    id: USER,
    email: 'ravi@example.com',
    phone: null,
    emailVerifiedAt: null,
    phoneVerifiedAt: null,
    createdAt: null,
    mfaEnrolled: false,
  },
};

const membership = (overrides: Partial<MembershipSnapshot> = {}): MembershipSnapshot => ({
  organizationId: ORG,
  roleKey: 'cashier',
  permissions: ['pos.use', 'invoice.create'],
  branchIds: [BRANCH],
  status: 'active',
  ...overrides,
});

const options = () => ({ clock: new FixedClock(), logger: new MemoryLogger() });

describe('buildActorContext', () => {
  it('builds a scoped context from a session and an active membership', () => {
    const ctx = buildActorContext(session, membership(), {
      ...options(),
      isPlatformAdmin: false,
      correlationId: 'corr-1',
    });
    expect(ctx.actorId).toBe(USER);
    expect(ctx.organizationId).toBe(ORG);
    expect(ctx.branchIds).toEqual([BRANCH]);
    expect(ctx.isPlatformAdmin).toBe(false);
    expect(ctx.correlationId).toBe('corr-1');
    expect(hasPermission(ctx, 'pos.use')).toBe(true);
    expect(hasPermission(ctx, 'ledger.post')).toBe(false);
    expect(requirePermission(ctx, 'invoice.create').ok).toBe(true);
  });

  it('turns an owner role into the wildcard', () => {
    const ctx = buildActorContext(
      session,
      membership({ permissions: ['*'], branchIds: null }),
      options(),
    );
    expect(ctx.permissions).toBe('*');
    expect(ctx.branchIds).toBeNull();
    expect(hasPermission(ctx, 'anything.at.all')).toBe(true);
  });

  it('is anonymous without a session, even when a membership is passed', () => {
    const logger = new MemoryLogger();
    const ctx = buildActorContext(null, membership(), {
      clock: new FixedClock(),
      logger,
      isPlatformAdmin: true,
    });
    expect(ctx.actorId).toBeNull();
    expect(ctx.organizationId).toBeNull();
    expect(ctx.isPlatformAdmin).toBe(false);
    expect(hasPermission(ctx, 'pos.use')).toBe(false);
    const denied = requirePermission(ctx, 'pos.use');
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe(CommonErrors.Unauthenticated.code);
    expect(logger.records.some((r) => r.level === 'warn')).toBe(true);
  });

  it('grants nothing for a suspended or invited membership but keeps the actor', () => {
    const ctx = buildActorContext(session, membership({ status: 'suspended' }), options());
    expect(ctx.actorId).toBe(USER);
    expect(ctx.organizationId).toBeNull();
    expect(hasPermission(ctx, 'pos.use')).toBe(false);
    const invited = buildActorContext(session, membership({ status: 'invited' }), options());
    expect(invited.organizationId).toBeNull();
  });

  it('keeps the platform admin flag for a signed-in user without a membership', () => {
    const ctx = buildActorContext(session, null, { ...options(), isPlatformAdmin: true });
    expect(ctx.isPlatformAdmin).toBe(true);
    expect(ctx.organizationId).toBeNull();
    expect(ctx.correlationId).toBe('no-correlation');
  });
});

describe('access helpers', () => {
  it('requireSelfOrPlatformAdmin resolves the target', () => {
    const self = buildActorContext(session, null, options());
    expect(requireSelfOrPlatformAdmin(self, undefined)).toEqual({ ok: true, value: USER });
    expect(requireSelfOrPlatformAdmin(self, USER)).toEqual({ ok: true, value: USER });
    const other = 'bbbbbbbb-0000-4000-8000-000000000001' as UserId;
    const denied = requireSelfOrPlatformAdmin(self, other);
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe(CommonErrors.Forbidden.code);
    const admin = buildActorContext(session, null, { ...options(), isPlatformAdmin: true });
    expect(requireSelfOrPlatformAdmin(admin, other)).toEqual({ ok: true, value: other });
    const anon = buildActorContext(null, null, options());
    expect(requireSelfOrPlatformAdmin(anon, undefined).ok).toBe(false);
  });

  it('requireServiceRole accepts only the wildcard', () => {
    const owner = buildActorContext(session, membership({ permissions: ['*'] }), options());
    expect(requireServiceRole(owner).ok).toBe(true);
    const cashier = buildActorContext(session, membership(), options());
    expect(requireServiceRole(cashier).ok).toBe(false);
  });
});
