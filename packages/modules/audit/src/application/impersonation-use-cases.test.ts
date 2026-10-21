import {
  FixedClock,
  asId,
  createActorContext,
  noopLogger,
  type ActorContext,
} from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { createInMemoryAudit, type InMemoryAuditModule } from '../infrastructure/module';

let audit: InMemoryAuditModule;
let clock: FixedClock;
const CASHIER = asId<'UserId'>('cccccccc-0000-4000-8000-0000000000c1');
let admin: ActorContext;
let owner: ActorContext;
let ownerB: ActorContext;
let cashier: ActorContext;

const input = {
  organizationId: WELL_KNOWN.organizationA,
  targetUserId: WELL_KNOWN.ownerA,
  consentReference: 'TICKET-7',
  reason: 'Check invoice totals',
};

beforeEach(() => {
  clock = new FixedClock();
  audit = createInMemoryAudit({ clock });
  const base = { clock, logger: noopLogger, correlationId: 'corr-imp' };
  admin = createActorContext({ ...base, actorId: WELL_KNOWN.ownerB, isPlatformAdmin: true });
  owner = createActorContext({
    ...base,
    organizationId: WELL_KNOWN.organizationA,
    actorId: WELL_KNOWN.ownerA,
    permissions: ['audit.view'],
  });
  ownerB = createActorContext({
    ...base,
    organizationId: WELL_KNOWN.organizationB,
    actorId: WELL_KNOWN.ownerB,
    permissions: '*',
  });
  cashier = createActorContext({
    ...base,
    organizationId: WELL_KNOWN.organizationA,
    actorId: CASHIER,
    permissions: ['pos.use'],
  });
});

describe('StartImpersonationSessionUseCase', () => {
  it('starts a session for a platform admin and audits it in the target organization', async () => {
    const started = await audit.startImpersonationSession.execute(
      { ...input, maxMinutes: 20, ip: '::1' },
      admin,
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.value.adminUserId).toBe(WELL_KNOWN.ownerB);
    expect(started.value.expiresAt.getTime() - started.value.startedAt.getTime()).toBe(20 * 60_000);
    const entry = audit.trail.entries.at(-1);
    expect(entry?.action).toBe('platform.impersonation.started');
    expect(entry?.organizationId).toBe(WELL_KNOWN.organizationA);
    expect(entry?.actorId).toBe(WELL_KNOWN.ownerB);
    expect(entry?.ip).toBe('::1');
  });

  it('rejects non-admins, invalid input, self impersonation and missing consent', async () => {
    const notAdmin = await audit.startImpersonationSession.execute(input, owner);
    expect(!notAdmin.ok && notAdmin.error.code).toBe('FORBIDDEN');
    const invalid = await audit.startImpersonationSession.execute(
      { ...input, organizationId: 'x' },
      admin,
    );
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const self = await audit.startImpersonationSession.execute(
      { ...input, targetUserId: WELL_KNOWN.ownerB },
      admin,
    );
    expect(!self.ok && self.error.code).toBe('AUDIT_SELF_IMPERSONATION');
    const noConsent = await audit.startImpersonationSession.execute(
      { ...input, consentReference: '   ' },
      admin,
    );
    expect(!noConsent.ok && noConsent.error.code).toBe('VALIDATION_FAILED');
    const tooLong = await audit.startImpersonationSession.execute(
      { ...input, maxMinutes: 999 },
      admin,
    );
    expect(!tooLong.ok && tooLong.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('EndImpersonationSessionUseCase', () => {
  it('ends an active session once and audits the end', async () => {
    const started = await audit.startImpersonationSession.execute(input, admin);
    const id = started.ok ? started.value.id : '';
    clock.advance(60_000);
    const ended = await audit.endImpersonationSession.execute({ sessionId: id }, admin);
    expect(ended.ok && ended.value.status).toBe('ended');
    expect(ended.ok && ended.value.endedBy).toBe(WELL_KNOWN.ownerB);
    expect(audit.trail.entries.at(-1)?.action).toBe('platform.impersonation.ended');
    expect(audit.trail.entries.at(-1)?.after).toMatchObject({ durationSeconds: 60 });
    const again = await audit.endImpersonationSession.execute({ sessionId: id }, admin);
    expect(!again.ok && again.error.code).toBe('AUDIT_IMPERSONATION_NOT_ACTIVE');
    const missing = await audit.endImpersonationSession.execute(
      { sessionId: WELL_KNOWN.organizationB },
      admin,
    );
    expect(!missing.ok && missing.error.code).toBe('AUDIT_IMPERSONATION_NOT_FOUND');
    const notAdmin = await audit.endImpersonationSession.execute({ sessionId: id }, owner);
    expect(!notAdmin.ok && notAdmin.error.code).toBe('FORBIDDEN');
    const invalid = await audit.endImpersonationSession.execute({ sessionId: 'x' }, admin);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('GetImpersonationSessionQuery / ListImpersonationSessionsQuery', () => {
  it('shows sessions to admins and to the targeted organization only', async () => {
    const started = await audit.startImpersonationSession.execute(input, admin);
    const id = started.ok ? started.value.id : '';
    const byAdmin = await audit.getImpersonationSession.execute({ sessionId: id }, admin);
    expect(byAdmin.ok && byAdmin.value.id).toBe(id);
    const byOwner = await audit.getImpersonationSession.execute({ sessionId: id }, owner);
    expect(byOwner.ok && byOwner.value.id).toBe(id);
    const byOtherOrg = await audit.getImpersonationSession.execute({ sessionId: id }, ownerB);
    expect(!byOtherOrg.ok && byOtherOrg.error.code).toBe('NOT_FOUND');
    const byCashier = await audit.getImpersonationSession.execute({ sessionId: id }, cashier);
    expect(!byCashier.ok && byCashier.error.code).toBe('FORBIDDEN');
    const invalid = await audit.getImpersonationSession.execute({ sessionId: 'x' }, admin);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');

    const adminList = await audit.listImpersonationSessions.execute({ activeOnly: true }, admin);
    expect(adminList.ok && adminList.value.items.map((s) => s.id)).toEqual([id]);
    const ownerList = await audit.listImpersonationSessions.execute(
      { organizationId: WELL_KNOWN.organizationB },
      owner,
    );
    // Members are always pinned to their own organization, whatever they ask for.
    expect(ownerList.ok && ownerList.value.items.map((s) => s.id)).toEqual([id]);
    const otherList = await audit.listImpersonationSessions.execute({}, ownerB);
    expect(otherList.ok && otherList.value.items).toEqual([]);
    const cashierList = await audit.listImpersonationSessions.execute({}, cashier);
    expect(!cashierList.ok && cashierList.error.code).toBe('FORBIDDEN');
    const filtered = await audit.listImpersonationSessions.execute(
      { adminUserId: WELL_KNOWN.ownerB, targetUserId: WELL_KNOWN.ownerA, limit: 5 },
      admin,
    );
    expect(filtered.ok && filtered.value.items.length).toBe(1);
    const invalidList = await audit.listImpersonationSessions.execute({ limit: 1000 }, admin);
    expect(!invalidList.ok && invalidList.error.code).toBe('VALIDATION_FAILED');
  });
});
