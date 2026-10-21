import {
  FixedClock,
  SequentialIdGenerator,
  asId,
  createActorContext,
  noopLogger,
  type UserId,
} from '@pravah/kernel';
import { WELL_KNOWN, describeContract } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { auditTrailContract } from './__contracts__/audit-trail.contract';
import { impersonationSessionsContract } from './__contracts__/impersonation-sessions.contract';
import { FakeAuditRpcClient } from './fake-audit-rpc-client';
import { SupabaseAuditEntryQuery } from './supabase-audit-entry-query';
import { SupabaseAuditTrail } from './supabase-audit-trail';
import { SupabaseImpersonationSessions } from './supabase-impersonation-sessions';

function fixture() {
  const clock = new FixedClock('2026-04-01T09:00:00.000Z');
  const rpc = new FakeAuditRpcClient({ clock, ids: new SequentialIdGenerator() });
  const trail = new SupabaseAuditTrail(rpc);
  const query = new SupabaseAuditEntryQuery(rpc);
  const sessions = new SupabaseImpersonationSessions(rpc);
  return { clock, rpc, trail, query, sessions };
}

describeContract(
  'AuditTrail',
  () => {
    const f = fixture();
    return { trail: f.trail, query: f.query, retention: f.trail, clock: f.clock };
  },
  auditTrailContract,
  'supabase (faked SQL functions)',
);

describeContract(
  'ImpersonationSessions',
  () => {
    const f = fixture();
    return {
      sessions: f.sessions,
      query: f.query,
      clock: f.clock,
      signInAsAdmin: (adminId: UserId) => {
        f.rpc.currentUserId = adminId;
      },
    };
  },
  impersonationSessionsContract,
  'supabase (faked SQL functions)',
);

describe('Supabase adapters: argument plumbing and error mapping', () => {
  const owner = (clock: FixedClock) =>
    createActorContext({
      clock,
      logger: noopLogger,
      correlationId: 'corr-x',
      organizationId: WELL_KNOWN.organizationA,
      actorId: WELL_KNOWN.ownerA,
      permissions: '*',
    });

  it('sends the prepared entry to audit_record with snake_case parameters', async () => {
    const f = fixture();
    const result = await f.trail.record(
      { action: 'product.updated', subjectType: 'product', subjectId: 'p1', after: { token: 'x' } },
      owner(f.clock),
    );
    expect(result.ok).toBe(true);
    expect(f.rpc.calls[0]?.fn).toBe('audit_record');
    expect(f.rpc.calls[0]?.args).toMatchObject({
      p_action: 'product.updated',
      p_subject_type: 'product',
      p_subject_id: 'p1',
      p_organization_id: WELL_KNOWN.organizationA,
      p_actor_id: WELL_KNOWN.ownerA,
      p_actor_type: 'user',
      p_after: { token: '[REDACTED]' },
      p_correlation_id: 'corr-x',
      p_occurred_at: '2026-04-01T09:00:00.000Z',
    });
  });

  it('maps CODE-prefixed SQL errors, privilege errors and unknown failures', async () => {
    const f = fixture();
    const ctx = owner(f.clock);
    const input = { action: 'product.updated', subjectType: 'product', subjectId: 'p1' };
    f.rpc.failNextWith = { message: 'FORBIDDEN: not a member of this organization', code: 'P0001' };
    const forbidden = await f.trail.record(input, ctx);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    expect(!forbidden.ok && forbidden.error.details.reason).toBe(
      'not a member of this organization',
    );

    f.rpc.failNextWith = { message: 'UNAUTHENTICATED', code: '28000' };
    const unauthenticated = await f.trail.record(input, ctx);
    expect(!unauthenticated.ok && unauthenticated.error.code).toBe('UNAUTHENTICATED');

    f.rpc.failNextWith = { message: 'permission denied for table audit_entries', code: '42501' };
    const denied = await f.trail.record(input, ctx);
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');

    f.rpc.failNextWith = { message: 'connection reset', code: null, details: 'x', hint: 'y' };
    const unexpected = await f.trail.record(input, ctx);
    expect(!unexpected.ok && unexpected.error.code).toBe('UNEXPECTED');
    expect(!unexpected.ok && unexpected.error.details).toMatchObject({
      message: 'connection reset',
      details: 'x',
      hint: 'y',
    });

    f.rpc.failNextWith = { message: 'AUDIT_IMPERSONATION_NOT_ACTIVE: ended' };
    const ended = await f.sessions.end(asId<'ImpersonationSessionId'>(WELL_KNOWN.ownerA), ctx);
    expect(!ended.ok && ended.error.code).toBe('AUDIT_IMPERSONATION_NOT_ACTIVE');

    f.rpc.failNextWith = { message: 'AUDIT_RETENTION_BELOW_MINIMUM: floors' };
    const purge = await f.trail.purgeExpired({ defaultDays: 1095, financialDays: 2555 });
    expect(!purge.ok && purge.error.code).toBe('AUDIT_RETENTION_BELOW_MINIMUM');

    f.rpc.failNextWith = { message: 'boom' };
    const list = await f.query.list({ scope: 'all', organizationId: null }, { limit: 5 });
    expect(!list.ok && list.error.code).toBe('UNEXPECTED');
    f.rpc.failNextWith = { message: 'boom' };
    const sessionList = await f.sessions.list({}, { limit: 5 });
    expect(!sessionList.ok && sessionList.error.code).toBe('UNEXPECTED');
  });

  it('reports an unexpected row shape instead of trusting the client', async () => {
    const clock = new FixedClock();
    const broken = {
      rpc: () => Promise.resolve({ data: { id: 'not-a-uuid' }, error: null }),
    };
    const trail = new SupabaseAuditTrail(broken);
    const result = await trail.record(
      { action: 'product.updated', subjectType: 'product', subjectId: 'p1' },
      owner(clock),
    );
    expect(!result.ok && result.error.code).toBe('UNEXPECTED');
    expect(!result.ok && result.error.details.reason).toBe('rpc returned an unexpected row shape');
    const purge = await trail.purgeExpired({ defaultDays: 1095, financialDays: 2555 });
    expect(!purge.ok && purge.error.code).toBe('UNEXPECTED');
    const query = new SupabaseAuditEntryQuery(broken);
    const list = await query.list({ scope: 'all', organizationId: null }, { limit: 5 });
    expect(!list.ok && list.error.code).toBe('UNEXPECTED');
    const sessions = new SupabaseImpersonationSessions(broken);
    const found = await sessions.findById(asId<'ImpersonationSessionId'>(WELL_KNOWN.ownerA), {});
    expect(!found.ok && found.error.code).toBe('UNEXPECTED');
  });

  it('rejects unknown functions through the fake like PostgREST would', async () => {
    const f = fixture();
    const response = await f.rpc.rpc('nope');
    expect(response.error?.code).toBe('42883');
    expect(response.error?.message).toContain('does not exist');
  });
});
