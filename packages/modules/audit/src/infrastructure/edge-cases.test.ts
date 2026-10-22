import {
  CommonErrors,
  FixedClock,
  SequentialIdGenerator,
  asId,
  createActorContext,
  err,
  noopLogger,
} from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { prepareImpersonationSession } from '../domain/impersonation';
import { type AuditTrail } from '../domain/ports';
import { FakeAuditRpcClient } from './fake-audit-rpc-client';
import { InMemoryAuditTrail } from './in-memory-audit-trail';
import { InMemoryImpersonationSessions } from './in-memory-impersonation-sessions';
import { rpcClientFrom } from './rpc-client';
import { SupabaseAuditEntryQuery } from './supabase-audit-entry-query';

const clock = new FixedClock('2026-04-01T09:00:00.000Z');
const base = { clock, logger: noopLogger, correlationId: 'corr-edge' };
const admin = createActorContext({ ...base, actorId: WELL_KNOWN.ownerB, isPlatformAdmin: true });
const owner = createActorContext({
  ...base,
  organizationId: WELL_KNOWN.organizationA,
  actorId: WELL_KNOWN.ownerA,
  permissions: '*',
});
const anonymous = createActorContext(base);

function session() {
  const prepared = prepareImpersonationSession(
    {
      adminUserId: WELL_KNOWN.ownerB,
      organizationId: WELL_KNOWN.organizationA,
      targetUserId: WELL_KNOWN.ownerA,
      consentReference: 'T',
      reason: 'r',
    },
    clock.now(),
  );
  if (!prepared.ok) throw new Error('fixture');
  return prepared.value;
}

describe('InMemoryImpersonationSessions guards and rollback', () => {
  it('requires a signed-in platform admin', async () => {
    const ids = new SequentialIdGenerator();
    const trail = new InMemoryAuditTrail({ clock, ids });
    const sessions = new InMemoryImpersonationSessions({ clock, ids, trail });
    const anon = await sessions.start(session(), anonymous);
    expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
    const member = await sessions.start(session(), owner);
    expect(!member.ok && member.error.code).toBe('FORBIDDEN');
    const endAnon = await sessions.end(asId('00000000-0000-4000-8000-000000000001'), anonymous);
    expect(!endAnon.ok && endAnon.error.code).toBe('UNAUTHENTICATED');
    const endMember = await sessions.end(asId('00000000-0000-4000-8000-000000000001'), owner);
    expect(!endMember.ok && endMember.error.code).toBe('FORBIDDEN');
    expect(sessions.sessions).toEqual([]);
  });

  it('rolls the session back when the audit entry cannot be written', async () => {
    const ids = new SequentialIdGenerator();
    const good = new InMemoryAuditTrail({ clock, ids });
    let fail = false;
    const flaky: AuditTrail = {
      record: (input, ctx) =>
        fail
          ? Promise.resolve(err(CommonErrors.Unexpected({ reason: 'db down' })))
          : good.record(input, ctx),
    };
    const sessions = new InMemoryImpersonationSessions({ clock, ids, trail: flaky });
    fail = true;
    const started = await sessions.start(session(), admin);
    expect(!started.ok && started.error.code).toBe('UNEXPECTED');
    expect(sessions.sessions).toEqual([]);

    fail = false;
    const ok = await sessions.start(session(), admin);
    if (!ok.ok) throw new Error('start failed');
    fail = true;
    const ended = await sessions.end(ok.value.id, admin);
    expect(!ended.ok && ended.error.code).toBe('UNEXPECTED');
    const still = await sessions.findById(ok.value.id, {});
    expect(still.ok && still.value?.status).toBe('active');
    expect(still.ok && still.value?.version).toBe(1);
  });
});

describe('rpc plumbing edge cases', () => {
  it('rpcClientFrom forwards calls to the supabase-js client', async () => {
    const fake = new FakeAuditRpcClient({ clock, ids: new SequentialIdGenerator() });
    const real = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    // a real client whose network call is answered by the fake SQL functions
    const client = rpcClientFrom(
      Object.assign(real, {
        rpc: (fn: string, args?: Readonly<Record<string, unknown>>) => fake.rpc(fn, args),
      }),
    );
    const response = await client.rpc('audit_list_entries', {
      p_scope: 'all',
      p_organization_id: null,
      p_id: null,
      p_actor_id: null,
      p_actor_type: null,
      p_action: null,
      p_action_prefix: null,
      p_subject_type: null,
      p_subject_id: null,
      p_correlation_id: null,
      p_from: null,
      p_to: null,
      p_cursor_occurred_at: null,
      p_cursor_id: null,
      p_limit: 5,
    });
    expect(response).toEqual({ data: [], error: null });
    expect(fake.calls.map((c) => c.fn)).toEqual(['audit_list_entries']);
  });

  it('the fake rejects an organization scope without an organization, like the SQL function', async () => {
    const fake = new FakeAuditRpcClient({ clock, ids: new SequentialIdGenerator() });
    const query = new SupabaseAuditEntryQuery(fake);
    const result = await query.list({ scope: 'organization', organizationId: null }, { limit: 5 });
    expect(!result.ok && result.error.code).toBe('VALIDATION_FAILED');
    fake.failNextWith = { message: 'boom' };
    const found = await query.findById(asId('00000000-0000-4000-8000-000000000001'), {
      scope: 'all',
      organizationId: null,
    });
    expect(!found.ok && found.error.code).toBe('UNEXPECTED');
  });
});
