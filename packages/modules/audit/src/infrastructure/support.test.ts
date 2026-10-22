import {
  FixedClock,
  SequentialIdGenerator,
  createActorContext,
  encodeCursor,
  noopLogger,
} from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { FakeAuditRpcClient } from './fake-audit-rpc-client';
import {
  compareKeysetDesc,
  decodeKeysetCursor,
  encodeKeysetCursor,
  isAfterPosition,
} from './keyset-cursor';
import { createAuditModule, createDemoAudit, createInMemoryAudit } from './module';
import { rpcClientFrom } from './rpc-client';
import {
  AuditEntryRowSchema,
  ImpersonationSessionRowSchema,
  auditEntryFromRow,
  impersonationSessionFromRow,
  normalizeInet,
  parseRows,
} from './rows';
import { mapRpcError } from './supabase-errors';

describe('keyset cursor', () => {
  const a = {
    at: new Date('2026-04-01T09:00:00.000Z'),
    id: '00000000-0000-4000-8000-000000000002',
  };
  const b = {
    at: new Date('2026-04-01T09:00:00.000Z'),
    id: '00000000-0000-4000-8000-000000000001',
  };
  const c = {
    at: new Date('2026-04-01T08:00:00.000Z'),
    id: '00000000-0000-4000-8000-000000000009',
  };

  it('round-trips and rejects garbage', () => {
    const decoded = decodeKeysetCursor(encodeKeysetCursor(a));
    expect(decoded.ok && decoded.value).toEqual(a);
    expect(decodeKeysetCursor(undefined)).toEqual({ ok: true, value: null });
    for (const bad of [
      '',
      '!!',
      'eyJ0IjoieCJ9',
      encodeCursor({ t: 'not-a-date', i: a.id }),
      encodeCursor([1]),
    ]) {
      const result = decodeKeysetCursor(bad);
      expect(result.ok, bad).toBe(false);
    }
    const noId = decodeKeysetCursor(encodeKeysetCursor({ at: a.at, id: 'nope' }));
    expect(!noId.ok && noId.error.code).toBe('AUDIT_INVALID_CURSOR');
  });

  it('orders newest first, id as tie-breaker', () => {
    expect(compareKeysetDesc(a, b)).toBeLessThan(0);
    expect(compareKeysetDesc(b, a)).toBeGreaterThan(0);
    expect(compareKeysetDesc(a, a)).toBe(0);
    expect(compareKeysetDesc(c, a)).toBeGreaterThan(0);
    expect(isAfterPosition(b, a)).toBe(true);
    expect(isAfterPosition(a, b)).toBe(false);
    expect(isAfterPosition(c, a)).toBe(true);
    expect(isAfterPosition(a, c)).toBe(false);
  });
});

describe('rows', () => {
  it('maps an audit row with PostgREST timestamps', () => {
    const row = AuditEntryRowSchema.parse({
      id: '00000000-0000-4000-8000-000000000001',
      organization_id: WELL_KNOWN.organizationA,
      actor_id: null,
      actor_type: 'system',
      action: 'invoice.voided',
      subject_type: 'invoice',
      subject_id: 'i1',
      before: null,
      after: { a: 1 },
      diff: { a: { before: null, after: 1 } },
      ip: '203.0.113.9',
      device: null,
      correlation_id: 'c',
      event_id: null,
      occurred_at: '2026-04-01T09:00:00+00:00',
    });
    const entry = auditEntryFromRow(row);
    expect(entry.occurredAt.toISOString()).toBe('2026-04-01T09:00:00.000Z');
    expect(entry.organizationId).toBe(WELL_KNOWN.organizationA);
    expect(entry.actorId).toBeNull();
    expect(entry.diff).toEqual({ a: { before: null, after: 1 } });
    expect(auditEntryFromRow({ ...row, ip: '203.0.113.9/32' }).ip).toBe('203.0.113.9');
    expect(auditEntryFromRow({ ...row, ip: '::1/128' }).ip).toBe('::1');
    expect(auditEntryFromRow({ ...row, ip: '10.0.0.0/8' }).ip).toBe('10.0.0.0/8');
    expect(normalizeInet(null)).toBeNull();
  });

  it('maps a session row', () => {
    const row = ImpersonationSessionRowSchema.parse({
      id: '00000000-0000-4000-8000-000000000001',
      admin_user_id: WELL_KNOWN.ownerB,
      organization_id: WELL_KNOWN.organizationA,
      target_user_id: WELL_KNOWN.ownerA,
      consent_reference: 'T',
      reason: 'R',
      status: 'ended',
      started_at: '2026-04-01T09:00:00+00:00',
      expires_at: '2026-04-01T10:00:00+00:00',
      ended_at: '2026-04-01T09:30:00+00:00',
      ended_by: WELL_KNOWN.ownerB,
      ip: null,
      device: 'x',
      version: 2,
    });
    const session = impersonationSessionFromRow(row);
    expect(session.endedAt?.toISOString()).toBe('2026-04-01T09:30:00.000Z');
    expect(session.endedBy).toBe(WELL_KNOWN.ownerB);
    const open = impersonationSessionFromRow({
      ...row,
      ended_at: null,
      ended_by: null,
      status: 'active',
    });
    expect(open.endedAt).toBeNull();
    expect(open.endedBy).toBeNull();
  });

  it('parseRows reports issues', () => {
    const result = parseRows(AuditEntryRowSchema, [{ id: 1 }]);
    expect(!result.ok && result.error.code).toBe('UNEXPECTED');
    expect(!result.ok && Array.isArray(result.error.details.issues)).toBe(true);
  });
});

describe('mapRpcError', () => {
  it('maps common and audit codes and falls back to UNEXPECTED', () => {
    expect(mapRpcError({ message: 'NOT_FOUND: organization' }).code).toBe('NOT_FOUND');
    expect(mapRpcError({ message: 'VALIDATION_FAILED: reason required' }).code).toBe(
      'VALIDATION_FAILED',
    );
    expect(mapRpcError({ message: 'CONFLICT' }).code).toBe('CONFLICT');
    expect(mapRpcError({ message: 'INVALID_STATE_TRANSITION: x' }).code).toBe(
      'INVALID_STATE_TRANSITION',
    );
    expect(mapRpcError({ message: 'DUPLICATE_REQUEST' }).code).toBe('DUPLICATE_REQUEST');
    expect(mapRpcError({ message: 'AUDIT_CONSENT_REQUIRED: consent' }).code).toBe(
      'AUDIT_CONSENT_REQUIRED',
    );
    expect(
      mapRpcError({ message: 'AUDIT_ENTRIES_IMMUTABLE: audit entries cannot be updated' }).code,
    ).toBe('AUDIT_ENTRIES_IMMUTABLE');
    expect(mapRpcError({ message: 'SOME_OTHER_CODE: x' }).code).toBe('UNEXPECTED');
    expect(mapRpcError({ message: 'lowercase message' }).code).toBe('UNEXPECTED');
    expect(mapRpcError({ message: 'x', code: '42501' }).code).toBe('FORBIDDEN');
  });
});

describe('composition', () => {
  it('createInMemoryAudit wires everything deterministically', async () => {
    const audit = createInMemoryAudit();
    expect(audit.handlers.map((h) => h.name)).toContain('audit.onInvoiceVoided');
    expect(audit.handlers.length).toBe(10);
    expect(audit.trail).toBe(audit.query);
    expect(audit.clock.now().toISOString()).toBe('2026-01-01T00:00:00.000Z');
    const custom = createInMemoryAudit({
      clock: new FixedClock('2030-01-01T00:00:00Z'),
      ids: new SequentialIdGenerator('ffffffff-ffff-4fff-8fff-'),
    });
    expect(custom.clock.now().getUTCFullYear()).toBe(2030);
    expect(custom.ids.next()).toBe('ffffffff-ffff-4fff-8fff-000000000001');
    const demo = createDemoAudit();
    expect(demo.ids.next()).toMatch(/^[0-9a-f-]{36}$/);
    expect(Math.abs(demo.clock.now().getTime() - Date.now())).toBeLessThan(5000);
    const admin = createActorContext({
      clock: audit.clock,
      logger: noopLogger,
      actorId: WELL_KNOWN.ownerB,
      isPlatformAdmin: true,
    });
    const page = await audit.listPlatformAudit.execute({}, admin);
    expect(page.ok && page.value.items).toEqual([]);
  });

  it('createAuditModule accepts an rpc client or a real supabase-js client', () => {
    const clock = new FixedClock();
    const rpc = new FakeAuditRpcClient({ clock, ids: new SequentialIdGenerator() });
    const viaRpc = createAuditModule({ rpc, clock });
    expect(viaRpc.handlers.length).toBe(10);
    expect(viaRpc.retention).toBe(viaRpc.trail);
    // A real client type-checks against the adapters without casts; nothing is sent until awaited.
    const real = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const viaSupabase = createAuditModule({ supabase: real, purge: { purgeMaxBatches: 3 } });
    expect(viaSupabase.listAuditEntries).toBeDefined();
    expect(typeof rpcClientFrom(real).rpc).toBe('function');
    expect(() => createAuditModule({ supabase: real, purge: { purgeBatchSize: 0 } })).toThrow(
      RangeError,
    );
  });
});
