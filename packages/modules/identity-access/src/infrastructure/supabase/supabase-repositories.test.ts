import { CommonErrors, type UserId } from '@pravah/kernel';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { DataExportJob } from '../../domain/data-export-job';
import { IdentityErrors } from '../../domain/errors';
import { DEFAULT_PREFERENCES } from '../../domain/preferences';
import { type DataExportJobId, type SessionId } from '../../domain/types';
import { UserProfile } from '../../domain/user-profile';
import { asClientLike, type SupabaseClientLike } from './client';
import { FakeSupabaseClient } from './fake-client';
import { SupabaseDataExportJobRepository } from './supabase-data-export-job-repository';
import { SupabasePlatformAdminLookup } from './supabase-platform-admin-lookup';
import { SupabaseSessionRegistry } from './supabase-session-registry';
import { SupabaseUserProfileRepository } from './supabase-user-profile-repository';

const USER = 'aaaaaaaa-0000-4000-8000-000000000001' as UserId;
const SESSION = '00000000-0000-4000-8000-0000000000a1' as SessionId;
const JOB = '00000000-0000-4000-8000-0000000000e1' as DataExportJobId;

const profileRow = (overrides: Record<string, unknown> = {}) => ({
  id: USER,
  display_name: 'Ravi',
  avatar_file_id: null,
  email: 'ravi@example.com',
  phone: null,
  email_verified_at: '2026-04-01T09:00:00.123456+00:00',
  phone_verified_at: null,
  locale: 'en-IN',
  timezone: 'Asia/Kolkata',
  theme: 'dark',
  preferences: { reducedMotion: true },
  marketing_consent: false,
  consent_log: [{ key: 'marketing', granted: false, at: '2026-04-01T09:00:00.000Z', source: 's' }],
  registered_at: '2026-04-01T09:00:00+00:00',
  registration_method: 'password',
  deletion_requested_at: null,
  deleted_at: null,
  version: 3,
  created_at: '2026-04-01T09:00:00+00:00',
  updated_at: '2026-04-01T09:00:00+00:00',
  ...overrides,
});

const sessionRow = (overrides: Record<string, unknown> = {}) => ({
  id: SESSION,
  user_id: USER,
  supabase_session_id: 'sess-1',
  device_label: 'Chrome on Mac',
  platform: 'web',
  user_agent: 'UA',
  ip_address: '203.0.113.9',
  last_seen_at: '2026-04-01T09:00:00+00:00',
  revoked_at: null,
  created_at: '2026-04-01T09:00:00+00:00',
  ...overrides,
});

const jobRow = (overrides: Record<string, unknown> = {}) => ({
  id: JOB,
  user_id: USER,
  status: 'queued',
  file_id: null,
  requested_at: '2026-04-01T09:00:00+00:00',
  started_at: null,
  completed_at: null,
  error: null,
  ...overrides,
});

describe('real supabase-js client', () => {
  it('exposes the query chain the repositories rely on (no network until awaited)', () => {
    const real = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const like: SupabaseClientLike = asClientLike(real);
    const table = like.from('user_profiles');
    expect(typeof table.select).toBe('function');
    expect(typeof table.update).toBe('function');
    const chain = table.select('*').eq('id', USER).in('status', ['queued']).is('revoked_at', null);
    const ordered = chain.order('last_seen_at', { ascending: false }).limit(1);
    expect(typeof ordered.then).toBe('function');
    expect(typeof ordered.maybeSingle).toBe('function');
    expect(typeof like.rpc('identity_record_login', {}).then).toBe('function');
    const repository = new SupabaseUserProfileRepository(real);
    expect(repository).toBeInstanceOf(SupabaseUserProfileRepository);
  });
});

describe('SupabaseUserProfileRepository', () => {
  it('finds a profile by id through RLS and maps the row', async () => {
    const client = new FakeSupabaseClient().respond(() => ({ data: profileRow(), error: null }));
    const repo = new SupabaseUserProfileRepository(client);
    const result = await repo.findById(USER);
    expect(client.lastQuery()).toEqual([
      'from(user_profiles)',
      'select(*)',
      `eq(id,${USER})`,
      'maybeSingle()',
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value?.props).toMatchObject({
      displayName: 'Ravi',
      preferences: { locale: 'en-IN', theme: 'dark', reducedMotion: true },
      version: 3,
    });
    expect(result.value?.props.emailVerifiedAt?.toISOString()).toBe('2026-04-01T09:00:00.123Z');
    expect(result.value?.isRegistered).toBe(true);
  });

  it('returns null for no row and Unexpected for a malformed row', async () => {
    const empty = new FakeSupabaseClient().respond(() => ({ data: null, error: null }));
    expect(await new SupabaseUserProfileRepository(empty).findById(USER)).toEqual({
      ok: true,
      value: null,
    });
    const broken = new FakeSupabaseClient().respond(() => ({ data: { id: 'nope' }, error: null }));
    const result = await new SupabaseUserProfileRepository(broken).findById(USER);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe(CommonErrors.Unexpected.code);
  });

  it('registers through identity_register_user with the right arguments', async () => {
    const client = new FakeSupabaseClient().respondToRpc('identity_register_user', {
      data: { profile: profileRow(), created: true },
      error: null,
    });
    const result = await new SupabaseUserProfileRepository(client).register({
      userId: USER,
      displayName: 'Ravi',
      method: 'password',
      email: 'ravi@example.com',
      phone: null,
      preferences: { ...DEFAULT_PREFERENCES, locale: 'hi-IN' },
    });
    expect(client.rpcs).toEqual([
      {
        fn: 'identity_register_user',
        args: {
          p_display_name: 'Ravi',
          p_method: 'password',
          p_locale: 'hi-IN',
          p_timezone: 'Asia/Kolkata',
          p_email: 'ravi@example.com',
          p_phone: null,
        },
      },
    ]);
    expect(result.ok && result.value.created).toBe(true);
    expect(result.ok && result.value.profile.props.displayName).toBe('Ravi');
  });

  it('saves editable columns with a version guard and maps no row to Conflict', async () => {
    const client = new FakeSupabaseClient().respond(() => ({
      data: profileRow({ version: 4 }),
      error: null,
    }));
    const profile = UserProfile.rehydrate({
      ...(
        (await new SupabaseUserProfileRepository(client).findById(USER)) as { value: UserProfile }
      ).value.props,
    });
    const renamed = profile.rename('Ravi K', new Date('2026-04-02T00:00:00Z'));
    if (!renamed.ok) throw new Error('setup');
    const saved = await new SupabaseUserProfileRepository(client).save(renamed.value);
    const update = client.queries.at(-1)?.steps.find((s) => s.op === 'update');
    expect(update?.args[0]).toEqual({
      display_name: 'Ravi K',
      avatar_file_id: null,
      marketing_consent: false,
      consent_log: profile.props.consentLog,
      locale: 'en-IN',
      timezone: 'Asia/Kolkata',
      theme: 'dark',
      preferences: { reducedMotion: true },
    });
    expect(client.lastQuery().slice(2)).toEqual([
      `eq(id,${USER})`,
      'eq(version,4)',
      'select(*)',
      'maybeSingle()',
    ]);
    expect(saved.ok && saved.value.props.version).toBe(4);

    const stale = new FakeSupabaseClient().respond(() => ({ data: null, error: null }));
    const conflict = await new SupabaseUserProfileRepository(stale).save(renamed.value);
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.error.code).toBe(CommonErrors.Conflict.code);
  });

  it('runs lifecycle transitions through the SQL functions and maps raised codes', async () => {
    const client = new FakeSupabaseClient()
      .respondToRpc('identity_request_deletion', {
        data: profileRow({ deletion_requested_at: '2026-04-01T09:00:00+00:00' }),
        error: null,
      })
      .respondToRpc('identity_cancel_deletion', {
        data: null,
        error: { message: 'INVALID_STATE_TRANSITION: no deletion scheduled', code: 'P0001' },
      })
      .respondToRpc('identity_finalize_deletion', {
        data: null,
        error: {
          message: 'permission denied for function identity_finalize_deletion',
          code: '42501',
        },
      })
      .respondToRpc('identity_due_deletions', { data: [profileRow(), profileRow()], error: null });
    const repo = new SupabaseUserProfileRepository(client);
    const profile = UserProfile.rehydrate({
      ...(
        (await (async () => {
          const c = new FakeSupabaseClient().respond(() => ({ data: profileRow(), error: null }));
          return new SupabaseUserProfileRepository(c).findById(USER);
        })()) as { value: UserProfile }
      ).value.props,
    });
    const requested = profile.requestDeletion(new Date(), 'support');
    if (!requested.ok) throw new Error('setup');
    const scheduled = await repo.scheduleDeletion(requested.value);
    expect(scheduled.ok && scheduled.value.status).toBe('deletion_scheduled');
    expect(client.rpcs.at(-1)).toEqual({
      fn: 'identity_request_deletion',
      args: { p_source: 'support' },
    });

    const cancelled = await repo.cancelDeletion(profile);
    expect(cancelled.ok).toBe(false);
    if (!cancelled.ok) expect(cancelled.error.code).toBe(CommonErrors.InvalidStateTransition.code);

    const finalized = await repo.finalizeDeletion(profile);
    expect(finalized.ok).toBe(false);
    if (!finalized.ok) expect(finalized.error.code).toBe(CommonErrors.Forbidden.code);

    const due = await repo.listDueForDeletion(new Date('2026-05-02T00:00:00Z'), 10);
    expect(due.ok && due.value.length).toBe(2);
    expect(client.rpcs.at(-1)).toEqual({
      fn: 'identity_due_deletions',
      args: { p_before: '2026-05-02T00:00:00.000Z', p_limit: 10 },
    });
  });

  it('reads defaults for preferences and writes the preference columns', async () => {
    const empty = new FakeSupabaseClient().respond(() => ({ data: null, error: null }));
    expect(await new SupabaseUserProfileRepository(empty).getPreferences(USER)).toEqual({
      ok: true,
      value: DEFAULT_PREFERENCES,
    });
    const client = new FakeSupabaseClient().respond(() => ({
      data: profileRow({ theme: 'light' }),
      error: null,
    }));
    const saved = await new SupabaseUserProfileRepository(client).savePreferences(USER, {
      ...DEFAULT_PREFERENCES,
      theme: 'light',
    });
    expect(client.queries.at(-1)?.steps[0]).toEqual({
      op: 'update',
      args: [
        {
          locale: 'en-IN',
          timezone: 'Asia/Kolkata',
          theme: 'light',
          preferences: { reducedMotion: false },
        },
      ],
    });
    expect(saved.ok && saved.value.theme).toBe('light');
    const missing = await new SupabaseUserProfileRepository(empty).savePreferences(
      USER,
      DEFAULT_PREFERENCES,
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe(CommonErrors.NotFound.code);
  });
});

describe('SupabaseSessionRegistry', () => {
  it('records a login through identity_record_login and parses the outcome', async () => {
    const client = new FakeSupabaseClient().respondToRpc('identity_record_login', {
      data: { sessionId: SESSION, isNewDevice: true, session: sessionRow() },
      error: null,
    });
    const result = await new SupabaseSessionRegistry(client).recordLogin({
      userId: USER,
      supabaseSessionId: 'sess-1',
      deviceLabel: 'Chrome on Mac',
      platform: 'web',
      userAgent: 'UA',
      ipAddress: '203.0.113.9',
    });
    expect(client.rpcs[0]).toEqual({
      fn: 'identity_record_login',
      args: {
        p_supabase_session_id: 'sess-1',
        p_device_label: 'Chrome on Mac',
        p_platform: 'web',
        p_user_agent: 'UA',
        p_ip: '203.0.113.9',
      },
    });
    expect(result.ok && result.value.isNewDevice).toBe(true);
    expect(result.ok && result.value.session.props.deviceLabel).toBe('Chrome on Mac');
    const unauth = new FakeSupabaseClient().respondToRpc('identity_record_login', {
      data: null,
      error: { message: 'UNAUTHENTICATED: sign in first', code: '28000' },
    });
    const denied = await new SupabaseSessionRegistry(unauth).recordLogin({
      userId: USER,
      supabaseSessionId: 's',
      deviceLabel: null,
      platform: 'web',
      userAgent: null,
      ipAddress: null,
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe(CommonErrors.Unauthenticated.code);
  });

  it('builds the expected list and lookup queries', async () => {
    const client = new FakeSupabaseClient().respond((q) =>
      q.steps.some((s) => s.op === 'maybeSingle')
        ? { data: sessionRow(), error: null }
        : {
            data: [sessionRow(), sessionRow({ id: '00000000-0000-4000-8000-0000000000a2' })],
            error: null,
          },
    );
    const registry = new SupabaseSessionRegistry(client);
    const active = await registry.listForUser(USER, { includeRevoked: false });
    expect(client.lastQuery()).toEqual([
      'from(user_sessions)',
      'select(*)',
      `eq(user_id,${USER})`,
      'is(revoked_at,null)',
      'order(last_seen_at,[object Object])',
    ]);
    expect(active.ok && active.value.length).toBe(2);
    await registry.listForUser(USER, { includeRevoked: true });
    expect(client.lastQuery()).not.toContain('is(revoked_at,null)');
    const byId = await registry.findById(SESSION, USER);
    expect(client.lastQuery()).toEqual([
      'from(user_sessions)',
      'select(*)',
      `eq(id,${SESSION})`,
      `eq(user_id,${USER})`,
      'maybeSingle()',
    ]);
    expect(byId.ok && byId.value?.id).toBe(SESSION);
    const bySupabaseId = await registry.findBySupabaseSessionId(USER, 'sess-1');
    expect(client.lastQuery()).toContain('eq(supabase_session_id,sess-1)');
    expect(bySupabaseId.ok && bySupabaseId.value?.props.supabaseSessionId).toBe('sess-1');
  });

  it('revokes through the SQL functions', async () => {
    const client = new FakeSupabaseClient()
      .respondToRpc('identity_revoke_session', {
        data: sessionRow({ revoked_at: '2026-04-01T10:00:00+00:00' }),
        error: null,
      })
      .respondToRpc('identity_revoke_other_sessions', { data: 2, error: null });
    const registry = new SupabaseSessionRegistry(client);
    const revoked = await registry.revoke(SESSION, USER);
    expect(revoked.ok && revoked.value.status).toBe('revoked');
    expect(client.rpcs[0]).toEqual({
      fn: 'identity_revoke_session',
      args: { p_session_id: SESSION },
    });
    const count = await registry.revokeOthers(USER, 'keep');
    expect(count).toEqual({ ok: true, value: 2 });
    expect(client.rpcs[1]).toEqual({
      fn: 'identity_revoke_other_sessions',
      args: { p_keep_supabase_session_id: 'keep' },
    });
    const notFound = new FakeSupabaseClient().respondToRpc('identity_revoke_session', {
      data: null,
      error: { message: 'IDENTITY_SESSION_NOT_FOUND: no such session', code: 'P0001' },
    });
    const missing = await new SupabaseSessionRegistry(notFound).revoke(SESSION, USER);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe(IdentityErrors.SessionNotFound.code);
  });
});

describe('SupabaseDataExportJobRepository', () => {
  it('requests through the SQL function and reads with the right filters', async () => {
    const client = new FakeSupabaseClient()
      .respondToRpc('identity_request_data_export', { data: jobRow(), error: null })
      .respond((q) =>
        q.steps.some((s) => s.op === 'maybeSingle')
          ? { data: jobRow(), error: null }
          : { data: [jobRow(), jobRow({ status: 'done' })], error: null },
      );
    const repo = new SupabaseDataExportJobRepository(client);
    const job = DataExportJob.request({ id: JOB, userId: USER, now: new Date() });
    const requested = await repo.request(job);
    expect(requested.ok && requested.value.props.status).toBe('queued');
    expect(client.rpcs[0]).toEqual({ fn: 'identity_request_data_export', args: undefined });

    const pending = await repo.findPendingForUser(USER);
    expect(client.lastQuery()).toEqual([
      'from(data_export_jobs)',
      'select(*)',
      `eq(user_id,${USER})`,
      'in(status,queued,running)',
      'order(requested_at,[object Object])',
      'limit(1)',
      'maybeSingle()',
    ]);
    expect(pending.ok && pending.value?.id).toBe(JOB);

    const list = await repo.listForUser(USER, 5);
    expect(client.lastQuery()).toContain('limit(5)');
    expect(list.ok && list.value.length).toBe(2);
    const queued = await repo.listQueued(3);
    expect(client.lastQuery()).toContain('eq(status,queued)');
    expect(queued.ok).toBe(true);
    const byId = await repo.findById(JOB);
    expect(byId.ok && byId.value?.id).toBe(JOB);
  });

  it('updates worker-side columns and maps a missing row', async () => {
    const client = new FakeSupabaseClient().respond(() => ({
      data: jobRow({ status: 'running', started_at: '2026-04-01T09:01:00+00:00' }),
      error: null,
    }));
    const started = DataExportJob.request({ id: JOB, userId: USER, now: new Date() }).start(
      new Date('2026-04-01T09:01:00Z'),
    );
    if (!started.ok) throw new Error('setup');
    const updated = await new SupabaseDataExportJobRepository(client).update(started.value);
    expect(client.queries[0]?.steps[0]).toEqual({
      op: 'update',
      args: [
        {
          status: 'running',
          file_id: null,
          started_at: '2026-04-01T09:01:00.000Z',
          completed_at: null,
          error: null,
        },
      ],
    });
    expect(updated.ok && updated.value.props.status).toBe('running');
    const gone = new FakeSupabaseClient().respond(() => ({ data: null, error: null }));
    const missing = await new SupabaseDataExportJobRepository(gone).update(started.value);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe(IdentityErrors.DataExportJobNotFound.code);
  });
});

describe('SupabasePlatformAdminLookup', () => {
  it('answers from the platform_admins row', async () => {
    const admin = new FakeSupabaseClient().respond(() => ({
      data: { user_id: USER },
      error: null,
    }));
    expect(await new SupabasePlatformAdminLookup(admin).isPlatformAdmin(USER)).toEqual({
      ok: true,
      value: true,
    });
    expect(admin.lastQuery()).toEqual([
      'from(platform_admins)',
      'select(user_id)',
      `eq(user_id,${USER})`,
      'maybeSingle()',
    ]);
    const nobody = new FakeSupabaseClient().respond(() => ({ data: null, error: null }));
    expect(await new SupabasePlatformAdminLookup(nobody).isPlatformAdmin(USER)).toEqual({
      ok: true,
      value: false,
    });
    const failing = new FakeSupabaseClient().respond(() => ({
      data: null,
      error: { message: 'boom' },
    }));
    const result = await new SupabasePlatformAdminLookup(failing).isPlatformAdmin(USER);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe(CommonErrors.Unexpected.code);
  });
});
