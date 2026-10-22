import {
  createActorContext,
  noopLogger,
  type ActorContext,
  type FixedClock,
  type Id,
} from '@pravah/kernel';
import { WELL_KNOWN, type ContractSuite } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { FULL_MASK } from '../../domain/redaction';
import { type AuditEntryQuery, type AuditRetention, type AuditTrail } from '../../domain/ports';
import { DEFAULT_RETENTION_POLICY } from '../../domain/retention';
import { collectPages } from './collect-pages';

/** What an adapter under test exposes. `clock` is the store's notion of now (used by purges). */
export interface AuditStoreUnderTest {
  readonly trail: AuditTrail;
  readonly query: AuditEntryQuery;
  readonly retention: AuditRetention;
  readonly clock: FixedClock;
}

const EVENT_A = '10000000-0000-4000-8000-000000000001';
const EVENT_B = '10000000-0000-4000-8000-000000000002';

/**
 * Behaviour every AuditTrail/AuditEntryQuery/AuditRetention implementation must share. Run it
 * against the in-memory store and against the Supabase adapters (with the SQL functions faked).
 */
export const auditTrailContract: ContractSuite<AuditStoreUnderTest> = (factory) => {
  let store: AuditStoreUnderTest;
  let owner: ActorContext;
  let service: ActorContext;
  let admin: ActorContext;

  beforeEach(async () => {
    store = await factory();
    const base = { clock: store.clock, logger: noopLogger, correlationId: 'corr-1' };
    owner = createActorContext({
      ...base,
      organizationId: WELL_KNOWN.organizationA,
      actorId: WELL_KNOWN.ownerA,
      permissions: ['audit.view'],
    });
    service = createActorContext({
      ...base,
      organizationId: WELL_KNOWN.organizationA,
      permissions: '*',
    });
    admin = createActorContext({ ...base, actorId: WELL_KNOWN.ownerB, isPlatformAdmin: true });
  });

  it('records a redacted, diffed entry for a signed-in user and reads it back', async () => {
    const recorded = await store.trail.record(
      {
        action: 'customer.updated',
        subjectType: 'customer',
        subjectId: 'c-1',
        before: { name: 'A', phone: '+919876543210', password: 'x' },
        after: { name: 'B', phone: '+919876543210', password: 'y' },
        ip: '203.0.113.9',
        device: 'Chrome on macOS',
      },
      owner,
    );
    expect(recorded.ok).toBe(true);
    if (!recorded.ok) return;
    const entry = recorded.value;
    expect(entry.organizationId).toBe(WELL_KNOWN.organizationA);
    expect(entry.actorId).toBe(WELL_KNOWN.ownerA);
    expect(entry.actorType).toBe('user');
    expect(entry.before).toEqual({ name: 'A', phone: '***********10', password: FULL_MASK });
    expect(entry.diff).toEqual({ name: { before: 'A', after: 'B' } });
    expect(entry.ip).toBe('203.0.113.9');
    expect(entry.occurredAt.toISOString()).toBe(store.clock.now().toISOString());

    const page = await store.query.list(
      { scope: 'organization', organizationId: WELL_KNOWN.organizationA },
      { limit: 10 },
    );
    expect(page.ok && page.value.items.map((e) => e.id)).toEqual([entry.id]);
    const byId = await store.query.findById(entry.id, {
      scope: 'organization',
      organizationId: WELL_KNOWN.organizationA,
    });
    expect(byId.ok && byId.value?.id).toBe(entry.id);
    const wrongOrg = await store.query.findById(entry.id, {
      scope: 'organization',
      organizationId: WELL_KNOWN.organizationB,
    });
    expect(wrongOrg.ok && wrongOrg.value).toBeNull();
  });

  it('lists newest first with keyset pagination and honours filters', async () => {
    const ids: Id<'AuditEntryId'>[] = [];
    for (let i = 0; i < 5; i += 1) {
      store.clock.advance(1000);
      const result = await store.trail.record(
        {
          action: i % 2 === 0 ? 'invoice.voided' : 'product.updated',
          subjectType: i % 2 === 0 ? 'invoice' : 'product',
          subjectId: `s-${i}`,
          actor: { id: i === 4 ? WELL_KNOWN.ownerB : WELL_KNOWN.ownerA, type: 'user' },
          occurredAt: store.clock.now(),
        },
        service,
      );
      if (result.ok) ids.push(result.value.id);
    }
    const filter = { scope: 'organization' as const, organizationId: WELL_KNOWN.organizationA };
    const first = await store.query.list(filter, { limit: 2 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.items.map((e) => e.id)).toEqual([ids[4], ids[3]]);
    expect(first.value.nextCursor).not.toBeNull();
    const second = await store.query.list(filter, {
      limit: 2,
      cursor: first.value.nextCursor ?? '',
    });
    expect(second.ok && second.value.items.map((e) => e.id)).toEqual([ids[2], ids[1]]);
    const third = await store.query.list(filter, {
      limit: 2,
      cursor: second.ok ? (second.value.nextCursor ?? '') : '',
    });
    expect(third.ok && third.value.items.map((e) => e.id)).toEqual([ids[0]]);
    expect(third.ok && third.value.nextCursor).toBeNull();

    const byAction = await store.query.list({ ...filter, action: 'invoice.voided' }, { limit: 10 });
    expect(byAction.ok && byAction.value.items.length).toBe(3);
    const byPrefix = await store.query.list({ ...filter, actionPrefix: 'product.' }, { limit: 10 });
    expect(byPrefix.ok && byPrefix.value.items.length).toBe(2);
    const bySubject = await store.query.list(
      { ...filter, subjectType: 'invoice', subjectId: 's-2' },
      { limit: 10 },
    );
    expect(bySubject.ok && bySubject.value.items.map((e) => e.id)).toEqual([ids[2]]);
    const byActor = await store.query.list(
      { ...filter, actorId: WELL_KNOWN.ownerB },
      { limit: 10 },
    );
    expect(byActor.ok && byActor.value.items.map((e) => e.id)).toEqual([ids[4]]);
    const byType = await store.query.list({ ...filter, actorType: 'service' }, { limit: 10 });
    expect(byType.ok && byType.value.items.length).toBe(0);
    const from = new Date(store.clock.now().getTime() - 2000);
    const to = new Date(store.clock.now().getTime() - 500);
    const byRange = await store.query.list({ ...filter, from, to }, { limit: 10 });
    expect(byRange.ok && byRange.value.items.map((e) => e.id)).toEqual([ids[3], ids[2]]);
    const byCorrelation = await store.query.list(
      { ...filter, correlationId: 'nope' },
      { limit: 10 },
    );
    expect(byCorrelation.ok && byCorrelation.value.items.length).toBe(0);
    const invalid = await store.query.list(filter, { limit: 2, cursor: 'not-a-cursor' });
    expect(!invalid.ok && invalid.error.code).toBe('AUDIT_INVALID_CURSOR');
  });

  it('pages through entries that share one timestamp without losing or repeating any', async () => {
    // One SQL transaction (or one burst of handler calls) gives many entries the same time; the id
    // breaks the tie, and a cursor taken inside the tie must still reach every remaining entry.
    const at = store.clock.now();
    const recorded: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const result = await store.trail.record(
        { action: 'invoice.voided', subjectType: 'invoice', subjectId: `tie-${i}`, occurredAt: at },
        service,
      );
      if (!result.ok) throw new Error(result.error.code);
      recorded.push(result.value.id);
    }
    const filter = { scope: 'organization' as const, organizationId: WELL_KNOWN.organizationA };
    const seen = await collectPages((page) => store.query.list(filter, page), 2);
    expect(seen.map((e) => e.id)).toEqual([...recorded].sort().reverse());
    expect(seen.every((e) => e.occurredAt.getTime() === at.getTime())).toBe(true);
  });

  it('separates platform entries from organization entries', async () => {
    const platform = await store.trail.record(
      { action: 'platform.plan.changed', subjectType: 'plan', subjectId: 'growth' },
      admin,
    );
    const tenant = await store.trail.record(
      { action: 'product.updated', subjectType: 'product', subjectId: 'p-1' },
      owner,
    );
    expect(platform.ok && platform.value.organizationId).toBeNull();
    const platformOnly = await store.query.list(
      { scope: 'platform', organizationId: null },
      { limit: 10 },
    );
    expect(platformOnly.ok && platformOnly.value.items.map((e) => e.id)).toEqual([
      platform.ok ? platform.value.id : '',
    ]);
    const all = await store.query.list({ scope: 'all', organizationId: null }, { limit: 10 });
    expect(all.ok && all.value.items.length).toBe(2);
    const org = await store.query.list(
      { scope: 'organization', organizationId: WELL_KNOWN.organizationA },
      { limit: 10 },
    );
    expect(org.ok && org.value.items.map((e) => e.id)).toEqual([tenant.ok ? tenant.value.id : '']);
  });

  it('returns the existing entry when the same event is recorded twice', async () => {
    const input = {
      action: 'invoice.voided',
      subjectType: 'invoice',
      subjectId: 'i-1',
      eventId: EVENT_A,
    };
    const first = await store.trail.record(input, service);
    const again = await store.trail.record({ ...input, after: { late: true } }, service);
    const other = await store.trail.record({ ...input, eventId: EVENT_B }, service);
    expect(first.ok && again.ok && first.value.id).toBe(again.ok ? again.value.id : '');
    expect(other.ok && other.value.id).not.toBe(first.ok ? first.value.id : '');
    const page = await store.query.list(
      { scope: 'organization', organizationId: WELL_KNOWN.organizationA },
      { limit: 10 },
    );
    expect(page.ok && page.value.items.length).toBe(2);
  });

  it('purges expired entries by policy, keeps financial ones longer and records the purge', async () => {
    const now = store.clock.now();
    const at = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000);
    const oldFinancial = await store.trail.record(
      { action: 'invoice.voided', subjectType: 'invoice', subjectId: 'old', occurredAt: at(2600) },
      service,
    );
    const midFinancial = await store.trail.record(
      { action: 'invoice.voided', subjectType: 'invoice', subjectId: 'mid', occurredAt: at(1200) },
      service,
    );
    const oldPlain = await store.trail.record(
      { action: 'product.updated', subjectType: 'product', subjectId: 'old', occurredAt: at(1200) },
      service,
    );
    const recent = await store.trail.record(
      { action: 'product.updated', subjectType: 'product', subjectId: 'new', occurredAt: at(10) },
      service,
    );
    expect(oldFinancial.ok && midFinancial.ok && oldPlain.ok && recent.ok).toBe(true);

    const purged = await store.retention.purgeExpired(DEFAULT_RETENTION_POLICY);
    expect(purged).toEqual({ ok: true, value: { deleted: 2 } });
    const remaining = await store.query.list(
      { scope: 'organization', organizationId: WELL_KNOWN.organizationA },
      { limit: 10 },
    );
    expect(remaining.ok && remaining.value.items.map((e) => e.subjectId).sort()).toEqual([
      'mid',
      'new',
    ]);
    const platform = await store.query.list(
      { scope: 'platform', organizationId: null },
      { limit: 10 },
    );
    expect(platform.ok && platform.value.items.map((e) => e.action)).toEqual([
      'platform.audit.purged',
    ]);
    expect(platform.ok && platform.value.items[0]?.after).toMatchObject({ deleted: 2 });

    const nothing = await store.retention.purgeExpired(DEFAULT_RETENTION_POLICY);
    expect(nothing).toEqual({ ok: true, value: { deleted: 0 } });
    const stillOne = await store.query.list(
      { scope: 'platform', organizationId: null },
      { limit: 10 },
    );
    expect(stillOne.ok && stillOne.value.items.length).toBe(1);
  });

  it('refuses a policy below the retention floors', async () => {
    const result = await store.retention.purgeExpired({ defaultDays: 30, financialDays: 30 });
    expect(!result.ok && result.error.code).toBe('AUDIT_RETENTION_BELOW_MINIMUM');
  });

  describe('validation', () => {
    it('rejects bad input before touching the store', async () => {
      const result = await store.trail.record(
        { action: 'nope', subjectType: 'x', subjectId: '1' },
        owner,
      );
      expect(!result.ok && result.error.code).toBe('AUDIT_INVALID_ACTION');
      const page = await store.query.list(
        { scope: 'organization', organizationId: WELL_KNOWN.organizationA },
        { limit: 10 },
      );
      expect(page.ok && page.value.items.length).toBe(0);
    });
  });
};
