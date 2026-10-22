import { FixedClock, createActorContext, noopLogger, type UserId } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { isServiceContext, prepareAuditEntry } from './audit-entry';
import { FULL_MASK } from './redaction';

const clock = new FixedClock('2026-04-01T09:00:00.000Z');
const base = { clock, logger: noopLogger, correlationId: 'corr-1' };
const owner = createActorContext({
  ...base,
  organizationId: WELL_KNOWN.organizationA,
  actorId: WELL_KNOWN.ownerA,
  permissions: '*',
});
const service = createActorContext({
  ...base,
  organizationId: WELL_KNOWN.organizationA,
  permissions: '*',
});
const admin = createActorContext({ ...base, actorId: WELL_KNOWN.ownerB, isPlatformAdmin: true });
const anonymous = createActorContext({ ...base, organizationId: WELL_KNOWN.organizationA });

const input = {
  action: 'invoice.voided',
  subjectType: 'invoice',
  subjectId: 'inv-1',
  before: { status: 'issued', customer: { phone: '+919876543210' } },
  after: {
    status: 'void',
    customer: { phone: '+919876543210' },
    voidedAt: new Date('2026-04-01T08:59:00Z'),
  },
};

describe('isServiceContext', () => {
  it('is true only with every permission and no actor', () => {
    expect(isServiceContext(service)).toBe(true);
    expect(isServiceContext(owner)).toBe(false);
    expect(isServiceContext(anonymous)).toBe(false);
  });
});

describe('prepareAuditEntry', () => {
  it('builds a redacted, diffed entry for a signed-in user', () => {
    const result = prepareAuditEntry({ ...input, ip: ' 203.0.113.9 ', device: ' Chrome ' }, owner);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const entry = result.value;
    expect(entry.organizationId).toBe(WELL_KNOWN.organizationA);
    expect(entry.actorId).toBe(WELL_KNOWN.ownerA);
    expect(entry.actorType).toBe('user');
    expect(entry.occurredAt.toISOString()).toBe('2026-04-01T09:00:00.000Z');
    expect(entry.correlationId).toBe('corr-1');
    expect(entry.ip).toBe('203.0.113.9');
    expect(entry.device).toBe('Chrome');
    expect(entry.eventId).toBeNull();
    expect(entry.before).toEqual({ status: 'issued', customer: { phone: '***********10' } });
    expect(entry.after).toEqual({
      status: 'void',
      customer: { phone: '***********10' },
      voidedAt: '2026-04-01T08:59:00.000Z',
    });
    expect(entry.diff).toEqual({
      status: { before: 'issued', after: 'void' },
      voidedAt: { before: null, after: '2026-04-01T08:59:00.000Z' },
    });
  });

  it('ignores actor, time and event id overrides from a user context', () => {
    const result = prepareAuditEntry(
      {
        ...input,
        actor: { id: WELL_KNOWN.ownerB, type: 'system' },
        occurredAt: new Date('2020-01-01T00:00:00Z'),
        eventId: WELL_KNOWN.organizationB,
      },
      owner,
    );
    expect(result.ok && result.value.actorId).toBe(WELL_KNOWN.ownerA);
    expect(result.ok && result.value.actorType).toBe('user');
    expect(result.ok && result.value.occurredAt.toISOString()).toBe('2026-04-01T09:00:00.000Z');
    // (eventId, action) is unique platform-wide: a member who learned an event id must not be able
    // to pre-record it and turn the real handler's entry into a no-op, so the id is dropped.
    expect(result.ok && result.value.eventId).toBeNull();
    // ignored means ignored: not even validated
    const junk = prepareAuditEntry({ ...input, eventId: 'nope' }, owner);
    expect(junk.ok && junk.value.eventId).toBeNull();
  });

  it('honours overrides from a service context', () => {
    const at = new Date('2026-03-01T00:00:00.000Z');
    const asUser = prepareAuditEntry(
      {
        ...input,
        actor: { id: WELL_KNOWN.ownerB, type: 'user' },
        occurredAt: at,
        eventId: WELL_KNOWN.organizationB,
      },
      service,
    );
    expect(asUser.ok && asUser.value.actorId).toBe(WELL_KNOWN.ownerB);
    expect(asUser.ok && asUser.value.actorType).toBe('user');
    expect(asUser.ok && asUser.value.occurredAt.toISOString()).toBe(at.toISOString());
    expect(asUser.ok && asUser.value.eventId).toBe(WELL_KNOWN.organizationB);

    const plain = prepareAuditEntry(input, service);
    expect(plain.ok && plain.value.actorId).toBeNull();
    expect(plain.ok && plain.value.actorType).toBe('service');

    const system = prepareAuditEntry({ ...input, actor: { id: null, type: 'system' } }, service);
    expect(system.ok && system.value.actorType).toBe('system');

    const broken = prepareAuditEntry({ ...input, actor: { id: null, type: 'user' } }, service);
    expect(!broken.ok && broken.error.code).toBe('VALIDATION_FAILED');

    const badEvent = prepareAuditEntry({ ...input, eventId: 'nope' }, service);
    expect(!badEvent.ok && badEvent.error.code).toBe('VALIDATION_FAILED');
    expect(!badEvent.ok && badEvent.error.details).toEqual({ field: 'eventId' });
  });

  it('rejects anonymous callers and non-admin platform actions', () => {
    const anon = prepareAuditEntry(input, anonymous);
    expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
    const noOrg = createActorContext({
      ...base,
      actorId: 'cccccccc-0000-4000-8000-000000000009' as UserId,
    });
    const forbidden = prepareAuditEntry(input, noOrg);
    expect(!forbidden.ok && forbidden.error.code).toBe('AUDIT_PLATFORM_ACTION_FORBIDDEN');
    const platform = prepareAuditEntry(input, admin);
    expect(platform.ok && platform.value.organizationId).toBeNull();
    expect(platform.ok && platform.value.actorId).toBe(WELL_KNOWN.ownerB);
  });

  it('validates action, subject, ip and serialisability', () => {
    expect(prepareAuditEntry({ ...input, action: 'Bad' }, owner)).toMatchObject({
      ok: false,
      error: { code: 'AUDIT_INVALID_ACTION' },
    });
    expect(prepareAuditEntry({ ...input, subjectType: 'A.B' }, owner)).toMatchObject({
      ok: false,
      error: { code: 'AUDIT_INVALID_SUBJECT' },
    });
    expect(prepareAuditEntry({ ...input, subjectId: '' }, owner)).toMatchObject({
      ok: false,
      error: { code: 'AUDIT_INVALID_SUBJECT' },
    });
    expect(prepareAuditEntry({ ...input, ip: 'nope' }, owner)).toMatchObject({
      ok: false,
      error: { code: 'AUDIT_INVALID_IP' },
    });
    // the IPv4-mapped form Node reports behind dual-stack listeners is a valid address
    const mapped = prepareAuditEntry({ ...input, ip: '::ffff:203.0.113.9' }, owner);
    expect(mapped.ok && mapped.value.ip).toBe('::ffff:203.0.113.9');
    expect(prepareAuditEntry({ ...input, after: { big: 1n } }, owner)).toMatchObject({
      ok: false,
      error: { code: 'AUDIT_VALUE_NOT_JSON' },
    });
    expect(prepareAuditEntry({ ...input, before: () => 1 }, owner)).toMatchObject({
      ok: false,
      error: { code: 'AUDIT_VALUE_NOT_JSON' },
    });
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(prepareAuditEntry({ ...input, before: circular }, owner)).toMatchObject({
      ok: false,
      error: { code: 'AUDIT_VALUE_NOT_JSON' },
    });
  });

  it('normalises empty optional fields to null and redacts full-mask keys', () => {
    const result = prepareAuditEntry(
      {
        action: 'member.invited',
        subjectType: 'member',
        subjectId: 'm1',
        ip: '',
        device: '  ',
        after: { token: 'abc' },
      },
      owner,
    );
    expect(result.ok && result.value.ip).toBeNull();
    expect(result.ok && result.value.device).toBeNull();
    expect(result.ok && result.value.before).toBeNull();
    expect(result.ok && result.value.after).toEqual({ token: FULL_MASK });
    expect(result.ok && result.value.diff).toEqual({ token: { before: null, after: FULL_MASK } });
  });
});
