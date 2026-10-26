import { createClient } from '@supabase/supabase-js';
import { asId, unwrapOrThrow } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { createSupabasePlatformAdmin } from '../supabase-factory';
import { InMemoryBillingGateway } from '../gateways/billing-gateway';
import { InMemoryDocumentUrlSigner } from '../gateways/document-url-signer';
import { SupabaseBusinessDirectory, SupabaseVerificationQueue } from './businesses';
import { asPlatformAdminClientLike, decodeKeyset, encodeKeyset, mapSupabaseError } from './client';
import { ScriptedPlatformAdminClient, type ScriptedResponse } from './fake-client';
import { SupabaseImpersonationTokens } from './impersonation';
import { SupabaseModerationCaseRepository } from './moderation';
import {
  SupabaseJobRunRepository,
  SupabaseSystemHealthProbe,
  SupabaseWebhookLogReader,
} from './operations';
import { SupabaseCategoryRepository, SupabasePlatformSettingsRepository } from './platform';
import {
  SupabaseBlocklistLookup,
  SupabaseRiskSignalRepository,
  SupabaseRiskSignalSink,
} from './risk';

const ORG = WELL_KNOWN.organizationA;
const ADMIN = asId<'UserId'>('dddddddd-0000-4000-8000-000000000001');
const AT = new Date('2026-06-01T09:00:00.000Z');
const META = { adminUserId: ADMIN, correlationId: 'corr-1', at: AT, auditEventId: null };

const businessRow = {
  id: ORG,
  slug: 'chai-point',
  display_name: 'Chai Point',
  legal_name: 'Chai Point Pvt Ltd',
  status: 'active',
  plan_code: 'growth',
  business_type: 'retail',
  category_keys: ['retail'],
  gstin: null,
  verified_at: null,
  owner_user_id: WELL_KNOWN.ownerA,
  owner_name: 'Asha',
  owner_email: 'asha@example.com',
  owner_phone: null,
  member_count: 3,
  created_at: '2026-05-01T10:00:00.123+00:00',
  updated_at: '2026-05-02T10:00:00+00:00',
};

function client(respond: (fn: string) => ScriptedResponse) {
  return new ScriptedPlatformAdminClient((call) => respond(call.target));
}

describe('SupabaseBusinessDirectory', () => {
  it('searches with every filter, fetches one extra row and builds the next cursor', async () => {
    const fake = client(() => ({
      data: [businessRow, { ...businessRow, id: WELL_KNOWN.organizationB, slug: 'b' }],
    }));
    const page = unwrapOrThrow(
      await new SupabaseBusinessDirectory(fake).search(
        { query: 'chai', status: 'active', verified: false },
        { limit: 1 },
      ),
    );
    expect(fake.argsOf('admin_search_businesses')).toEqual({
      p_query: 'chai',
      p_status: 'active',
      p_plan_code: null,
      p_verified: false,
      p_business_type: null,
      p_cursor_at: null,
      p_cursor_id: null,
      p_limit: 2,
    });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      id: ORG,
      displayName: 'Chai Point',
      memberCount: 3,
      ownerEmail: 'asha@example.com',
    });
    expect(page.items[0]?.createdAt.toISOString()).toBe('2026-05-01T10:00:00.123Z');
    const cursor = unwrapOrThrow(decodeKeyset(page.nextCursor ?? undefined));
    expect(cursor).toEqual({ rank: null, at: '2026-05-01T10:00:00.123Z', id: ORG });
    await new SupabaseBusinessDirectory(fake).search(
      {},
      { limit: 1, cursor: page.nextCursor ?? '' },
    );
    expect(fake.argsOf('admin_search_businesses')).toMatchObject({
      p_cursor_at: '2026-05-01T10:00:00.123Z',
      p_cursor_id: ORG,
    });
  });

  it('reads the overview and maps a missing business to null', async () => {
    const overview = {
      ...businessRow,
      branch_count: 2,
      suspended_member_count: 1,
      pending_verification_id: null,
      open_moderation_cases: 4,
      open_risk_signals: 0,
      closure_requested_at: null,
      suspension_reason: null,
    };
    const found = await new SupabaseBusinessDirectory(client(() => ({ data: overview }))).overview(
      ORG,
    );
    expect(found.ok && found.value).toMatchObject({
      branchCount: 2,
      openModerationCases: 4,
      business: { slug: 'chai-point' },
    });
    const missing = await new SupabaseBusinessDirectory(client(() => ({ data: null }))).findById(
      ORG,
    );
    expect(missing).toEqual({ ok: true, value: null });
  });

  it('suspends and reactivates through the audited functions', async () => {
    const fake = client(() => ({ data: { ...businessRow, status: 'suspended' } }));
    const event = {
      name: 'OrganizationSuspended' as const,
      payload: {
        organizationId: ORG,
        reason: 'Fraud',
        suspendedBy: ADMIN,
        suspendedAt: AT.toISOString(),
      },
    };
    const suspended = await new SupabaseBusinessDirectory(fake).changeStatus(
      {
        organizationId: ORG,
        from: 'active',
        to: 'suspended',
        reason: 'Fraud',
        by: ADMIN,
        at: AT,
        event,
      },
      META,
    );
    expect(suspended.ok && suspended.value.status).toBe('suspended');
    expect(fake.argsOf('admin_suspend_org')).toEqual({
      p_org: ORG,
      p_reason: 'Fraud',
      p_correlation_id: 'corr-1',
    });
  });
});

describe('SupabaseVerificationQueue', () => {
  const row = {
    id: 'eeeeeeee-0000-4000-8000-000000000001',
    organization_id: ORG,
    status: 'pending',
    document_file_ids: ['ffffffff-0000-4000-8000-000000000001'],
    notes: null,
    requested_by: WELL_KNOWN.ownerA,
    decided_by: null,
    decided_at: null,
    reason: null,
    created_at: '2026-05-01T00:00:00+00:00',
    updated_at: '2026-05-01T00:00:00+00:00',
    business_name: 'Chai Point',
    business_slug: 'chai-point',
    business_status: 'active',
  };

  it('lists, finds and decides', async () => {
    const fake = client((fn) =>
      fn === 'admin_decide_verification'
        ? { data: { ...row, status: 'approved', decided_by: ADMIN, decided_at: AT.toISOString() } }
        : { data: [row] },
    );
    const queue = new SupabaseVerificationQueue(fake);
    const page = unwrapOrThrow(await queue.list({ organizationId: ORG }, { limit: 10 }));
    expect(page.items[0]).toMatchObject({ businessSlug: 'chai-point', status: 'pending' });
    expect(fake.argsOf('admin_list_verification_requests')).toMatchObject({
      p_status: 'pending',
      p_organization_id: ORG,
      p_limit: 11,
    });
    const one = unwrapOrThrow(await queue.findById(row.id));
    expect(one?.id).toBe(row.id);
    expect(fake.argsOf('admin_list_verification_requests')).toMatchObject({
      p_status: 'all',
      p_id: row.id,
    });
    if (one === null) throw new Error('the scripted row was not mapped');
    const decided = unwrapOrThrow(
      await queue.decide({ ...one, status: 'approved', reason: null }, META),
    );
    expect(decided.status).toBe('approved');
    expect(fake.argsOf('admin_decide_verification')).toEqual({
      p_request_id: row.id,
      p_decision: 'approved',
      p_reason: null,
      p_correlation_id: 'corr-1',
    });
  });
});

describe('settings, taxonomy, moderation and risk adapters', () => {
  it('reads settings from the table and public settings from the function', async () => {
    const fake = client((fn) =>
      fn === 'platform_settings'
        ? {
            data: [
              {
                key: 'fees',
                value: { a: 1 },
                is_public: false,
                version: 3,
                updated_at: '2026-05-01T00:00:00Z',
                updated_by: null,
                created_at: 'x',
              },
            ],
          }
        : { data: { support_email: 'help@pravah.app' } },
    );
    const repo = new SupabasePlatformSettingsRepository(fake);
    expect(unwrapOrThrow(await repo.list())).toEqual([
      {
        key: 'fees',
        value: { a: 1 },
        isPublic: false,
        version: 3,
        updatedAt: new Date('2026-05-01T00:00:00Z'),
        updatedBy: null,
      },
    ]);
    expect(fake.calls[0]?.ops).toEqual([
      { op: 'select', args: ['*'] },
      { op: 'order', args: ['key'] },
    ]);
    expect(unwrapOrThrow(await repo.listPublic())).toEqual([
      {
        key: 'support_email',
        value: 'help@pravah.app',
        isPublic: true,
        version: 0,
        updatedAt: null,
        updatedBy: null,
      },
    ]);
    await repo.update([{ key: 'fees', value: { a: 2 }, expectedVersion: 3 }], META);
    expect(fake.argsOf('admin_update_settings')).toEqual({
      p_changes: [{ key: 'fees', value: { a: 2 }, expectedVersion: 3 }],
      p_correlation_id: 'corr-1',
    });
  });

  it('filters the public taxonomy to active rows', async () => {
    const fake = client(() => ({
      data: [
        {
          key: 'retail',
          parent_key: null,
          name_en: 'Retail',
          name_hi: 'खुदरा',
          icon: 'shopping-bag',
          sort_order: 0,
          is_active: true,
          version: 1,
        },
      ],
    }));
    const repo = new SupabaseCategoryRepository(fake);
    const active = unwrapOrThrow(await repo.list({ includeInactive: false }));
    expect(active[0]).toMatchObject({ key: 'retail', nameHi: 'खुदरा' });
    expect(fake.calls[0]?.ops.map((o) => o.op)).toEqual(['select', 'eq', 'order', 'order']);
    await repo.list({ includeInactive: true });
    expect(fake.calls[1]?.ops.map((o) => o.op)).toEqual(['select', 'order', 'order']);
  });

  it('reports content and decides moderation cases', async () => {
    const caseRow = {
      id: '1a1a1a1a-0000-4000-8000-000000000001',
      subject_type: 'review',
      subject_id: '0f0f0f0f-0000-4000-8000-000000000001',
      organization_id: ORG,
      reporter_user_id: WELL_KNOWN.ownerA,
      reason: 'spam',
      details: null,
      status: 'open',
      decision: null,
      decision_note: null,
      decided_by: null,
      decided_at: null,
      created_at: '2026-05-01T00:00:00.000Z',
      open_reports_for_subject: 2,
    };
    const fake = client((fn) =>
      fn === 'admin_decide_moderation'
        ? {
            data: {
              ...caseRow,
              status: 'actioned',
              decision: 'hide',
              decision_note: 'Abusive',
              decided_by: ADMIN,
              decided_at: AT.toISOString(),
              open_reports_for_subject: 0,
              closed_reports: 2,
            },
          }
        : { data: fn === 'admin_report_content' ? caseRow : [caseRow] },
    );
    const repo = new SupabaseModerationCaseRepository(fake);
    const filed = unwrapOrThrow(
      await repo.fileReport({
        subjectType: 'review',
        subjectId: caseRow.subject_id,
        organizationId: ORG,
        reporterUserId: WELL_KNOWN.ownerA,
        reason: 'spam',
        details: null,
      }),
    );
    expect(filed.openReportsForSubject).toBe(2);
    const found = unwrapOrThrow(await repo.findById(caseRow.id));
    expect(fake.argsOf('admin_list_moderation_cases')).toMatchObject({
      p_status: null,
      p_id: caseRow.id,
    });
    if (found === null) throw new Error('the scripted case was not mapped');
    const decided = unwrapOrThrow(
      await repo.decide(found, { outcome: 'actioned', action: 'hide', note: 'Abusive' }, META),
    );
    expect(decided).toMatchObject({
      closedReports: 2,
      decided: { status: 'actioned', decision: 'hide' },
    });
    await repo.listByReporter(WELL_KNOWN.ownerA, { limit: 5 });
    expect(fake.argsOf('admin_list_my_reports')).toEqual({
      p_cursor_at: null,
      p_cursor_id: null,
      p_limit: 6,
    });
  });

  it('records risk signals through the service client and pages by score', async () => {
    const signalRow = {
      id: '3c3c3c3c-0000-4000-8000-000000000001',
      organization_id: ORG,
      kind: 'claim',
      subject_type: 'claim',
      subject_id: 'claim-1',
      customer_id: null,
      score: 80,
      details: { velocity: 4 },
      source: 'rewards',
      dedupe_key: 'claim:1',
      status: 'open',
      resolution_note: null,
      resolved_by: null,
      resolved_at: null,
      created_at: '2026-05-01T00:00:00.000Z',
    };
    const fake = client((fn) =>
      fn === 'admin_record_risk_signal'
        ? { data: signalRow }
        : {
            data: [
              signalRow,
              { ...signalRow, id: '3c3c3c3c-0000-4000-8000-000000000002', score: 70 },
            ],
          },
    );
    const sink = new SupabaseRiskSignalSink(fake);
    const recorded = unwrapOrThrow(
      await sink.record({
        organizationId: ORG,
        kind: 'claim',
        subjectType: 'claim',
        subjectId: ' claim-1 ',
        score: 80,
        details: { velocity: 4 },
        source: 'rewards',
        dedupeKey: 'claim:1',
      }),
    );
    expect(recorded.details).toEqual({ velocity: 4 });
    expect(fake.argsOf('admin_record_risk_signal')).toMatchObject({
      p_subject_id: 'claim-1',
      p_customer_id: null,
      p_dedupe_key: 'claim:1',
    });
    const invalid = await sink.record({
      organizationId: ORG,
      kind: 'claim',
      subjectType: 'claim',
      subjectId: 'x',
      score: 500,
      source: 'rewards',
    });
    expect(invalid.ok || invalid.error.code).toBe('VALIDATION_FAILED');
    const repo = new SupabaseRiskSignalRepository(fake);
    const page = unwrapOrThrow(await repo.list({ status: 'open' }, { limit: 1 }));
    expect(unwrapOrThrow(decodeKeyset(page.nextCursor ?? undefined))).toEqual({
      rank: 80,
      at: '2026-05-01T00:00:00.000Z',
      id: signalRow.id,
    });
    await repo.list({}, { limit: 1, cursor: page.nextCursor ?? '' });
    expect(fake.argsOf('admin_list_risk_signals')).toMatchObject({
      p_cursor_score: 80,
      p_cursor_id: signalRow.id,
    });
  });

  it('normalises lookup candidates before they reach SQL and skips empty lookups', async () => {
    const fake = client(() => ({
      data: [
        {
          id: '4d4d4d4d-0000-4000-8000-000000000001',
          kind: 'phone',
          value: '+919876543210',
          reason: 'Fraud',
          added_by: null,
          expires_at: null,
          risk_signal_id: null,
          created_at: '2026-05-01T00:00:00Z',
        },
      ],
    }));
    const lookup = new SupabaseBlocklistLookup(fake);
    const matches = unwrapOrThrow(
      await lookup.match([
        { kind: 'phone', value: '098765 43210' },
        { kind: 'ip', value: 'nope' },
      ]),
    );
    expect(matches[0]).toMatchObject({
      entryId: '4d4d4d4d-0000-4000-8000-000000000001',
      value: '+919876543210',
    });
    expect(fake.argsOf('admin_blocklist_match')).toEqual({
      p_candidates: [{ kind: 'phone', value: '+919876543210' }],
    });
    expect(await lookup.match([{ kind: 'ip', value: 'nope' }])).toEqual({ ok: true, value: [] });
    expect(fake.calls).toHaveLength(1);
  });
});

describe('impersonation and operations adapters', () => {
  const grantRow = {
    token_id: '5e5e5e5e-0000-4000-8000-000000000001',
    session_id: '6f6f6f6f-0000-4000-8000-000000000001',
    admin_user_id: ADMIN,
    target_user_id: WELL_KNOWN.ownerA,
    organization_id: ORG,
    consent_reference: 'T-1',
    expires_at: '2026-06-01T09:30:00.000Z',
    ended_at: null,
  };

  it('starts, validates and ends sessions with the SQL token', async () => {
    const token = 'a'.repeat(64);
    const fake = client((fn) => ({
      data: fn === 'admin_start_impersonation' ? { ...grantRow, token } : grantRow,
    }));
    const tokens = new SupabaseImpersonationTokens(fake);
    const ctx = { correlationId: 'corr-2' } as const;
    const issued = unwrapOrThrow(
      await tokens.start(
        {
          organizationId: ORG,
          targetUserId: WELL_KNOWN.ownerA,
          consentReference: 'T-1',
          reason: 'Help',
          ip: null,
          device: null,
        },
        { ...bedCtx(), ...ctx },
      ),
    );
    expect(issued.token).toBe(token);
    expect(issued.grant.expiresAt.toISOString()).toBe('2026-06-01T09:30:00.000Z');
    unwrapOrThrow(await tokens.validate(token));
    expect(fake.argsOf('admin_validate_impersonation')).toEqual({ p_token: token });
    await tokens.end({ sessionId: grantRow.session_id }, { ...bedCtx(), ...ctx });
    expect(fake.argsOf('admin_end_impersonation')).toEqual({
      p_session_id: grantRow.session_id,
      p_token: null,
      p_correlation_id: 'corr-2',
    });
  });

  it('parses the health probe output, including missing extensions', async () => {
    const health = {
      generated_at: '2026-06-01T09:00:00.000000+00:00',
      queue: {
        available: false,
        depth: null,
        oldest_message_age_seconds: null,
        total_messages: null,
      },
      outbox: { undispatched: 2, failed: 1, oldest_undispatched_at: '2026-06-01T08:00:00+00:00' },
      cron: {
        available: true,
        failures_last_24h: 1,
        recent_runs: [
          {
            job_name: 'voucher_expiry',
            status: 'failed',
            started_at: '2026-06-01T08:30:00+00:00',
            finished_at: null,
            message: 'boom',
          },
        ],
      },
      jobs: [
        {
          name: 'voucher_expiry',
          last_status: 'failed',
          last_started_at: '2026-06-01T08:30:00+00:00',
          last_finished_at: '2026-06-01T08:31:00+00:00',
          failures_last_24h: 1,
          running: 0,
        },
      ],
    };
    const snapshot = unwrapOrThrow(
      await new SupabaseSystemHealthProbe(client(() => ({ data: health }))).snapshot(),
    );
    expect(snapshot.queue).toEqual({
      available: false,
      depth: null,
      oldestMessageAgeSeconds: null,
      totalMessages: null,
    });
    expect(snapshot.outbox.oldestUndispatchedAt?.toISOString()).toBe('2026-06-01T08:00:00.000Z');
    expect(snapshot.cron.recentRuns[0]).toMatchObject({
      jobName: 'voucher_expiry',
      status: 'failed',
      message: 'boom',
    });
    expect(snapshot.jobs[0]).toMatchObject({
      name: 'voucher_expiry',
      lastStatus: 'failed',
      failuresLast24h: 1,
    });
    const broken = await new SupabaseSystemHealthProbe(
      client(() => ({ data: { ...health, outbox: { undispatched: -1 } } })),
    ).snapshot();
    expect(broken.ok || broken.error.code).toBe('ROW_SHAPE_INVALID');
  });

  it('records job runs with the service client and maps webhook rows with optional columns', async () => {
    const run = {
      id: '7a7a7a7a-0000-4000-8000-000000000001',
      name: 'voucher_expiry',
      status: 'running',
      started_at: '2026-06-01T09:00:00.000Z',
      finished_at: null,
      error: null,
      meta: {},
    };
    const session = client(() => ({ data: [run] }));
    const service = client(() => ({ data: run }));
    const jobs = new SupabaseJobRunRepository(session, service);
    await jobs.record({
      phase: 'complete',
      id: run.id,
      name: 'voucher_expiry',
      outcome: 'failed',
      startedAt: AT,
      error: 'timeout',
      meta: {},
    });
    expect(service.argsOf('admin_record_job')).toEqual({
      p_id: run.id,
      p_name: 'voucher_expiry',
      p_status: 'failed',
      p_started_at: AT.toISOString(),
      p_error: 'timeout',
      p_meta: {},
    });
    expect(session.calls).toHaveLength(0);
    await jobs.list({ name: 'voucher_expiry' }, { limit: 5 });
    expect(session.argsOf('admin_list_job_runs')).toMatchObject({
      p_name: 'voucher_expiry',
      p_limit: 6,
    });
    const webhooks = new SupabaseWebhookLogReader(
      client(() => ({
        data: [
          {
            id: '8b8b8b8b-0000-4000-8000-000000000001',
            provider: 'razorpay',
            event_type: 'payment.captured',
            received_at: '2026-06-01T09:00:00Z',
          },
        ],
      })),
    );
    const page = unwrapOrThrow(await webhooks.list({}, { limit: 5 }));
    expect(page.items[0]).toMatchObject({
      providerEventId: null,
      signatureValid: null,
      processedAt: null,
      processingError: null,
      payload: {},
    });
  });
});

describe('errors, cursors and a real client', () => {
  it('maps SQL error codes, constraint names and SQLSTATEs to domain errors', () => {
    expect(
      mapSupabaseError({ message: 'ADMIN_REPORT_RATE_LIMITED: at most 10 reports per hour' }).code,
    ).toBe('ADMIN_REPORT_RATE_LIMITED');
    expect(
      mapSupabaseError({ message: 'CONFLICT: setting fees is at version 3, not 2' }).code,
    ).toBe('CONFLICT');
    expect(
      mapSupabaseError({ message: 'FORBIDDEN: platform admin only', code: '42501' }).code,
    ).toBe('FORBIDDEN');
    expect(
      mapSupabaseError({
        message: 'duplicate key',
        code: '23505',
        details: 'moderation_cases_one_open_per_reporter_idx',
      }).code,
    ).toBe('ADMIN_REPORT_DUPLICATE');
    expect(
      mapSupabaseError({
        message:
          'duplicate key value violates unique constraint "blocklist_entries_kind_value_key"',
        code: '23505',
      }).code,
    ).toBe('ADMIN_BLOCKLIST_ENTRY_EXISTS');
    expect(mapSupabaseError({ message: 'other duplicate', code: '23505' }).code).toBe('CONFLICT');
    expect(
      mapSupabaseError({
        message: 'permission denied for function admin_record_job',
        code: '42501',
      }).code,
    ).toBe('FORBIDDEN');
    expect(mapSupabaseError({ message: 'violates foreign key', code: '23503' }).code).toBe(
      'VALIDATION_FAILED',
    );
    expect(mapSupabaseError({ message: 'jwt expired', code: '28000' }).code).toBe(
      'UNAUTHENTICATED',
    );
    const unknown = mapSupabaseError({ message: 'connection reset', code: '08006' });
    expect(unknown.code).toBe('UNEXPECTED');
    expect(unknown.details).toMatchObject({ message: 'connection reset' });
  });

  it('round-trips cursors and refuses tampered ones', () => {
    const cursor = encodeKeyset(42, AT, ORG);
    expect(decodeKeyset(cursor)).toEqual({
      ok: true,
      value: { rank: 42, at: AT.toISOString(), id: ORG },
    });
    expect(decodeKeyset(undefined)).toEqual({ ok: true, value: null });
    const bad = decodeKeyset('not-a-cursor');
    expect(bad.ok || bad.error.code).toBe('VALIDATION_FAILED');
  });

  it('accepts a real supabase-js client and exposes every step the adapters chain', () => {
    const real = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const like = asPlatformAdminClientLike(real);
    const chain = like
      .from('platform_categories')
      .select('*')
      .eq('is_active', true)
      .order('sort_order')
      .order('key');
    expect(typeof chain.then).toBe('function');
    expect(typeof like.rpc('platform_public_settings', {}).then).toBe('function');
    const { module, deps } = createSupabasePlatformAdmin({
      client: real,
      serviceClient: real,
      billing: new InMemoryBillingGateway({ now: () => AT }),
      files: new InMemoryDocumentUrlSigner({ now: () => AT }),
    });
    expect(typeof module.useCases.suspendBusiness.execute).toBe('function');
    expect(deps.publisher).toBeDefined();
  });
});

function bedCtx() {
  return {
    organizationId: null,
    actorId: ADMIN,
    permissions: new Set<string>(),
    branchIds: null,
    isPlatformAdmin: true,
    correlationId: 'corr-x',
    clock: { now: () => AT },
    logger: {
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
      child: () => noop,
    },
  };
}

const noop = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => noop,
} as const;
