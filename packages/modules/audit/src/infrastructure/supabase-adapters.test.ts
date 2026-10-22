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
import { ExportAuditCsvUseCase } from '../application/export-audit-csv';
import { parseCsv } from '../domain/csv';
import { DEFAULT_RETENTION_POLICY } from '../domain/retention';
import { auditTrailContract } from './__contracts__/audit-trail.contract';
import { collectPages } from './__contracts__/collect-pages';
import { impersonationSessionsContract } from './__contracts__/impersonation-sessions.contract';
import { FakeAuditRpcClient } from './fake-audit-rpc-client';
import { type AuditEntryRow } from './rows';
import { type RpcClient } from './rpc-client';
import { SupabaseAuditEntryQuery } from './supabase-audit-entry-query';
import {
  AUDIT_PURGE_RPC,
  DEFAULT_PURGE_BATCH_SIZE,
  SupabaseAuditTrail,
} from './supabase-audit-trail';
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
      {
        action: 'product.updated',
        subjectType: 'product',
        subjectId: 'p1',
        after: { token: 'x' },
        // a signed-in user cannot claim an event id; audit_record would ignore it as well
        eventId: '10000000-0000-4000-8000-000000000001',
      },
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
      p_event_id: null,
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

/** What another module's SQL function hands `app.audit_append`: `now()` keeps its microseconds. */
const SQL_NOW = '2026-04-01T08:59:59.123456+00:00';
const ORG_A = { scope: 'organization' as const, organizationId: WELL_KNOWN.organizationA };

function sqlRow(
  subjectId: string,
  overrides: Partial<Omit<AuditEntryRow, 'id' | 'diff'>> = {},
): Omit<AuditEntryRow, 'id' | 'diff'> {
  return {
    organization_id: WELL_KNOWN.organizationA,
    actor_id: null,
    actor_type: 'system',
    action: 'stock.adjusted',
    subject_type: 'stock_item',
    subject_id: subjectId,
    before: null,
    after: null,
    ip: null,
    device: null,
    correlation_id: 'corr-sql',
    event_id: null,
    occurred_at: SQL_NOW,
    ...overrides,
  };
}

describe('Supabase adapters: keyset cursors against microsecond timestamps', () => {
  it('pages without loss through entries one SQL transaction wrote at the same instant', async () => {
    const f = fixture();
    const ids = ['a', 'b', 'c', 'd', 'e'].map((subject) => f.rpc.appendFromSql(sqlRow(subject)).id);
    // stored as app.audit_append stores them: millisecond precision, which a Date carries exactly
    expect(new Set(f.rpc.entries.map((e) => e.occurred_at))).toEqual(
      new Set(['2026-04-01T08:59:59.123+00:00']),
    );
    for (const limit of [1, 2, 4]) {
      const seen = await collectPages((page) => f.query.list(ORG_A, page), limit);
      expect(
        seen.map((e) => e.id),
        `limit ${limit}`,
      ).toEqual([...ids].sort().reverse());
    }
    const cursors = f.rpc.calls
      .filter((c) => c.fn === 'audit_list_entries')
      .map((c) => c.args.p_cursor_occurred_at)
      .filter((at) => at !== null);
    expect(new Set(cursors)).toEqual(new Set(['2026-04-01T08:59:59.123Z']));
  });

  it('the fake is as strict as Postgres: a microsecond row is not before a cursor on itself', async () => {
    // Rows that kept their microseconds (what audit_entries held before the millisecond rule) sort
    // after the millisecond cursor built from their own Date, so the next page skips the rest of
    // the tie. The fake compares like the database, so the passing test above is not its artefact.
    const f = fixture();
    const raw = (id: string): AuditEntryRow => ({ ...sqlRow(id), id, diff: null });
    f.rpc.entries.push(
      raw('00000000-0000-4000-8000-0000000000a1'),
      raw('00000000-0000-4000-8000-0000000000a2'),
    );
    const first = await f.query.list(ORG_A, { limit: 1 });
    if (!first.ok || first.value.nextCursor === null) throw new Error('expected a second page');
    expect(first.value.items.map((e) => e.id)).toEqual(['00000000-0000-4000-8000-0000000000a2']);
    const second = await f.query.list(ORG_A, { limit: 1, cursor: first.value.nextCursor });
    expect(second.ok && second.value.items).toEqual([]);
  });

  it('exports every entry of a tie to CSV across page boundaries', async () => {
    const f = fixture();
    for (let i = 0; i < 150; i += 1) f.rpc.appendFromSql(sqlRow(`s-${i}`));
    const viewer = createActorContext({
      clock: f.clock,
      logger: noopLogger,
      correlationId: 'corr-csv',
      organizationId: WELL_KNOWN.organizationA,
      actorId: WELL_KNOWN.ownerA,
      permissions: ['audit.view'],
    });
    const exported = await new ExportAuditCsvUseCase(f.query, f.trail).execute({}, viewer);
    if (!exported.ok) throw new Error(exported.error.code);
    expect(exported.value.rowCount).toBe(150);
    expect(exported.value.truncated).toBe(false);
    const ids = parseCsv(exported.value.csv)
      .slice(1)
      .map((row) => row[0]);
    expect(new Set(ids).size).toBe(150);
  });
});

describe('Supabase adapters: batched retention purge', () => {
  const OLD = '2015-01-01T00:00:00.000000+00:00';
  const seedExpired = (rpc: FakeAuditRpcClient, count: number) => {
    for (let i = 0; i < count; i += 1) rpc.appendFromSql(sqlRow(`old-${i}`, { occurred_at: OLD }));
  };
  const purgeEntries = (rpc: FakeAuditRpcClient) =>
    rpc.entries.filter((e) => e.action === 'platform.audit.purged').map((e) => e.after);

  it('passes the default batch size explicitly', async () => {
    const f = fixture();
    await f.trail.purgeExpired(DEFAULT_RETENTION_POLICY);
    expect(f.rpc.calls.map((c) => c.args)).toEqual([
      { p_default_days: 1095, p_financial_days: 2555, p_limit: DEFAULT_PURGE_BATCH_SIZE },
    ]);
  });

  it('calls again while batches come back full and audits every batch', async () => {
    const f = fixture();
    seedExpired(f.rpc, 5);
    const trail = new SupabaseAuditTrail(f.rpc, { purgeBatchSize: 2 });
    expect(await trail.purgeExpired(DEFAULT_RETENTION_POLICY)).toEqual({
      ok: true,
      value: { deleted: 5 },
    });
    expect(f.rpc.calls.map((c) => c.args.p_limit)).toEqual([2, 2, 2]);
    expect(purgeEntries(f.rpc)).toEqual([
      { deleted: 2, defaultDays: 1095, financialDays: 2555 },
      { deleted: 2, defaultDays: 1095, financialDays: 2555 },
      { deleted: 1, defaultDays: 1095, financialDays: 2555 },
    ]);
  });

  it('stops at the run bound and leaves the rest for the next run', async () => {
    const f = fixture();
    seedExpired(f.rpc, 5);
    const trail = new SupabaseAuditTrail(f.rpc, { purgeBatchSize: 2, purgeMaxBatches: 2 });
    expect(await trail.purgeExpired(DEFAULT_RETENTION_POLICY)).toEqual({
      ok: true,
      value: { deleted: 4 },
    });
    expect(await trail.purgeExpired(DEFAULT_RETENTION_POLICY)).toEqual({
      ok: true,
      value: { deleted: 1 },
    });
  });

  it('reports a failure part-way while the batches already committed stay deleted', async () => {
    const f = fixture();
    seedExpired(f.rpc, 5);
    let purgeCalls = 0;
    const flaky: RpcClient = {
      rpc: (fn, args) => {
        if (fn === AUDIT_PURGE_RPC) {
          purgeCalls += 1;
          // the second batch fails after the first one committed
          if (purgeCalls === 2) {
            return Promise.resolve({ data: null, error: { message: 'connection reset' } });
          }
        }
        return f.rpc.rpc(fn, args);
      },
    };
    const trail = new SupabaseAuditTrail(flaky, { purgeBatchSize: 2 });
    const result = await trail.purgeExpired(DEFAULT_RETENTION_POLICY);
    expect(!result.ok && result.error.code).toBe('UNEXPECTED');
    expect(purgeEntries(f.rpc)).toEqual([{ deleted: 2, defaultDays: 1095, financialDays: 2555 }]);
  });

  it('refuses batch options the SQL function would reject', () => {
    const f = fixture();
    for (const options of [
      { purgeBatchSize: 0 },
      { purgeBatchSize: 100_001 },
      { purgeBatchSize: 1.5 },
      { purgeMaxBatches: 0 },
    ]) {
      expect(() => new SupabaseAuditTrail(f.rpc, options), JSON.stringify(options)).toThrow(
        RangeError,
      );
    }
    expect(new SupabaseAuditTrail(f.rpc, { purgeBatchSize: 100_000 })).toBeInstanceOf(
      SupabaseAuditTrail,
    );
  });

  it('the fake validates p_limit like audit_purge_expired', async () => {
    const f = fixture();
    const response = await f.rpc.rpc(AUDIT_PURGE_RPC, {
      p_default_days: 1095,
      p_financial_days: 2555,
      p_limit: 0,
    });
    expect(response.error?.message).toMatch(/^VALIDATION_FAILED/);
  });
});
