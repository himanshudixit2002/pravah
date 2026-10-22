import {
  asId,
  createActorContext,
  noopLogger,
  type ActorContext,
  type FixedClock,
  type UserId,
} from '@pravah/kernel';
import { WELL_KNOWN, type ContractSuite } from '@pravah/testing';
import { beforeEach, expect, it } from 'vitest';
import {
  prepareImpersonationSession,
  type NewImpersonationSession,
} from '../../domain/impersonation';
import { type AuditEntryQuery, type ImpersonationSessions } from '../../domain/ports';
import { collectPages } from './collect-pages';

export interface ImpersonationStoreUnderTest {
  readonly sessions: ImpersonationSessions;
  /** Used to prove the start/end audit entries were written. */
  readonly query: AuditEntryQuery;
  readonly clock: FixedClock;
  /** Makes `adminId` the signed-in platform admin for the store (Supabase: the JWT; fake: a field). */
  signInAsAdmin(adminId: UserId): void;
}

const ADMIN = WELL_KNOWN.ownerB;
const OTHER_ADMIN = 'dddddddd-0000-4000-8000-000000000001' as UserId;

export const impersonationSessionsContract: ContractSuite<ImpersonationStoreUnderTest> = (
  factory,
) => {
  let store: ImpersonationStoreUnderTest;
  let admin: ActorContext;
  let prepared: NewImpersonationSession;

  beforeEach(async () => {
    store = await factory();
    store.signInAsAdmin(ADMIN);
    admin = createActorContext({
      clock: store.clock,
      logger: noopLogger,
      correlationId: 'corr-imp',
      actorId: ADMIN,
      isPlatformAdmin: true,
    });
    const result = prepareImpersonationSession(
      {
        adminUserId: ADMIN,
        organizationId: WELL_KNOWN.organizationA,
        targetUserId: WELL_KNOWN.ownerA,
        consentReference: 'TICKET-42',
        reason: 'Reproduce invoice bug',
        maxMinutes: 30,
        ip: '203.0.113.9',
        device: 'Firefox',
      },
      store.clock.now(),
    );
    if (!result.ok) throw new Error('fixture');
    prepared = result.value;
  });

  it('starts a session, records the audit entry in the target organization and lists it', async () => {
    const started = await store.sessions.start(prepared, admin);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const session = started.value;
    expect(session.adminUserId).toBe(ADMIN);
    expect(session.status).toBe('active');
    expect(session.startedAt.toISOString()).toBe(store.clock.now().toISOString());
    expect(session.expiresAt.getTime() - session.startedAt.getTime()).toBe(30 * 60_000);
    expect(session.version).toBe(1);

    const entries = await store.query.list(
      { scope: 'organization', organizationId: WELL_KNOWN.organizationA },
      { limit: 10 },
    );
    expect(entries.ok && entries.value.items.map((e) => e.action)).toEqual([
      'platform.impersonation.started',
    ]);
    expect(entries.ok && entries.value.items[0]?.actorId).toBe(ADMIN);
    expect(entries.ok && entries.value.items[0]?.subjectId).toBe(WELL_KNOWN.ownerA);
    expect(entries.ok && entries.value.items[0]?.after).toMatchObject({
      consentReference: 'TICKET-42',
    });

    const found = await store.sessions.findById(session.id, {});
    expect(found.ok && found.value?.id).toBe(session.id);
    const scoped = await store.sessions.findById(session.id, {
      organizationId: WELL_KNOWN.organizationB,
    });
    expect(scoped.ok && scoped.value).toBeNull();
    const listed = await store.sessions.list(
      { organizationId: WELL_KNOWN.organizationA, activeOnly: true },
      { limit: 5 },
    );
    expect(listed.ok && listed.value.items.map((s) => s.id)).toEqual([session.id]);
  });

  it('ends a session once, bumps the version and records the end', async () => {
    const started = await store.sessions.start(prepared, admin);
    if (!started.ok) throw new Error('start failed');
    store.clock.advance(5 * 60_000);
    const ended = await store.sessions.end(started.value.id, admin);
    expect(ended.ok).toBe(true);
    if (!ended.ok) return;
    expect(ended.value.status).toBe('ended');
    expect(ended.value.endedBy).toBe(ADMIN);
    expect(ended.value.endedAt?.toISOString()).toBe(store.clock.now().toISOString());
    expect(ended.value.version).toBe(2);
    const again = await store.sessions.end(started.value.id, admin);
    expect(!again.ok && again.error.code).toBe('AUDIT_IMPERSONATION_NOT_ACTIVE');
    const entries = await store.query.list(
      { scope: 'organization', organizationId: WELL_KNOWN.organizationA },
      { limit: 10 },
    );
    expect(entries.ok && entries.value.items.map((e) => e.action)).toEqual([
      'platform.impersonation.ended',
      'platform.impersonation.started',
    ]);
    const active = await store.sessions.list({ activeOnly: true }, { limit: 5 });
    expect(active.ok && active.value.items.length).toBe(0);
  });

  it('treats an expired session as not active', async () => {
    const started = await store.sessions.start(prepared, admin);
    if (!started.ok) throw new Error('start failed');
    store.clock.advance(31 * 60_000);
    const ended = await store.sessions.end(started.value.id, admin);
    expect(!ended.ok && ended.error.code).toBe('AUDIT_IMPERSONATION_NOT_ACTIVE');
    const active = await store.sessions.list({ activeOnly: true }, { limit: 5 });
    expect(active.ok && active.value.items.length).toBe(0);
  });

  it('pages through sessions started at the same instant without losing or repeating any', async () => {
    const started: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const result = await store.sessions.start(prepared, admin);
      if (!result.ok) throw new Error(result.error.code);
      started.push(result.value.id);
    }
    const seen = await collectPages((page) => store.sessions.list({}, page), 1);
    expect(seen.map((s) => s.id)).toEqual([...started].sort().reverse());
  });

  it('fails on unknown sessions and paginates newest first', async () => {
    const missing = await store.sessions.end(
      asId<'ImpersonationSessionId'>('00000000-0000-4000-8000-00000000ffff'),
      admin,
    );
    expect(!missing.ok && missing.error.code).toBe('AUDIT_IMPERSONATION_NOT_FOUND');
    const first = await store.sessions.start(prepared, admin);
    store.clock.advance(1000);
    store.signInAsAdmin(OTHER_ADMIN);
    const second = await store.sessions.start(
      { ...prepared, adminUserId: OTHER_ADMIN },
      { ...admin, actorId: OTHER_ADMIN },
    );
    const page = await store.sessions.list({}, { limit: 1 });
    expect(page.ok && page.value.items.map((s) => s.id)).toEqual([
      second.ok ? second.value.id : '',
    ]);
    const next = await store.sessions.list(
      {},
      { limit: 1, cursor: page.ok ? (page.value.nextCursor ?? '') : '' },
    );
    expect(next.ok && next.value.items.map((s) => s.id)).toEqual([first.ok ? first.value.id : '']);
    const byAdmin = await store.sessions.list({ adminUserId: OTHER_ADMIN }, { limit: 5 });
    expect(byAdmin.ok && byAdmin.value.items.length).toBe(1);
    const byTarget = await store.sessions.list({ targetUserId: WELL_KNOWN.ownerA }, { limit: 5 });
    expect(byTarget.ok && byTarget.value.items.length).toBe(2);
    const invalid = await store.sessions.list({}, { limit: 1, cursor: '???' });
    expect(!invalid.ok && invalid.error.code).toBe('AUDIT_INVALID_CURSOR');
  });
};
