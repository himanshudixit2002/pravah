import { type Clock, type IdGenerator } from '@pravah/kernel';
import { z } from 'zod';
import { ActorTypeSchema } from '../contracts/audit-entry';
import { JsonValueSchema } from '../contracts/json';
import { AUDIT_ACTIONS, AUDIT_SUBJECT_TYPES, isFinancialAction } from '../domain/actions';
import { computeShallowDiff } from '../domain/diff';
import { MIN_FINANCIAL_RETENTION_DAYS, MIN_RETENTION_DAYS } from '../domain/retention';
import { type AuditEntryRow, type ImpersonationSessionRow } from './rows';
import { type RpcClient, type RpcFailure, type RpcResponse } from './rpc-client';

const DAY_MS = 86_400_000;
const Timestamp = z.iso.datetime({ offset: true });
const Uuid = z.uuid();

const RecordArgs = z.object({
  p_action: z.string(),
  p_subject_type: z.string(),
  p_subject_id: z.string(),
  p_organization_id: Uuid.nullable(),
  p_before: JsonValueSchema.nullable(),
  p_after: JsonValueSchema.nullable(),
  p_actor_id: Uuid.nullable(),
  p_actor_type: ActorTypeSchema,
  p_ip: z.string().nullable(),
  p_device: z.string().nullable(),
  p_correlation_id: z.string(),
  p_event_id: Uuid.nullable(),
  p_occurred_at: Timestamp,
});

const ListArgs = z.object({
  p_scope: z.enum(['organization', 'platform', 'all']),
  p_organization_id: Uuid.nullable(),
  p_id: Uuid.nullable(),
  p_actor_id: Uuid.nullable(),
  p_actor_type: ActorTypeSchema.nullable(),
  p_action: z.string().nullable(),
  p_action_prefix: z.string().nullable(),
  p_subject_type: z.string().nullable(),
  p_subject_id: z.string().nullable(),
  p_correlation_id: z.string().nullable(),
  p_from: Timestamp.nullable(),
  p_to: Timestamp.nullable(),
  p_cursor_occurred_at: Timestamp.nullable(),
  p_cursor_id: Uuid.nullable(),
  p_limit: z.number().int().min(1).max(101),
});

const PurgeArgs = z.object({
  p_default_days: z.number().int(),
  p_financial_days: z.number().int(),
  p_limit: z.number().int().optional(),
});

const StartArgs = z.object({
  p_organization_id: Uuid,
  p_target_user_id: Uuid,
  p_consent_reference: z.string().min(1),
  p_reason: z.string().min(1),
  p_max_minutes: z.number().int().min(1).max(240),
  p_ip: z.string().nullable(),
  p_device: z.string().nullable(),
  p_correlation_id: z.string(),
});

const EndArgs = z.object({ p_session_id: Uuid, p_correlation_id: z.string() });

const ListSessionsArgs = z.object({
  p_organization_id: Uuid.nullable(),
  p_id: Uuid.nullable(),
  p_admin_user_id: Uuid.nullable(),
  p_target_user_id: Uuid.nullable(),
  p_active_only: z.boolean(),
  p_cursor_started_at: Timestamp.nullable(),
  p_cursor_id: Uuid.nullable(),
  p_limit: z.number().int().min(1).max(101),
});

/** PostgREST renders timestamptz as `2026-04-01T09:00:00+00:00`. */
function pgTimestamp(date: Date): string {
  return date.toISOString().replace('Z', '+00:00');
}

const TIMESTAMP = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/;

/** The whole second (epoch ms) and the fraction digits padded to microseconds. */
function splitTimestamp(value: string): { readonly secondMs: number; readonly micros: string } {
  const match = TIMESTAMP.exec(value);
  const head = match?.[1];
  const zone = match?.[3];
  if (head === undefined || zone === undefined) throw new Error(`not a timestamp: ${value}`);
  const fraction = match?.[2] ?? '';
  return { secondMs: Date.parse(`${head}${zone}`), micros: fraction.padEnd(6, '0').slice(0, 6) };
}

/**
 * Microseconds since the epoch: the precision Postgres stores and compares timestamptz at.
 * `Date.parse` stops at milliseconds, which would make this fake more lenient than the database
 * and hide cursors that lose rows sharing a timestamp.
 */
function pgMicros(value: string): bigint {
  const { secondMs, micros } = splitTimestamp(value);
  return BigInt(secondMs) * 1000n + BigInt(micros);
}

/** `date_trunc('milliseconds', value)`, rendered the way PostgREST renders it. */
function truncateToMillis(value: string): string {
  const { secondMs, micros } = splitTimestamp(value);
  return pgTimestamp(new Date(secondMs + Number(micros.slice(0, 3))));
}

function byMicros(a: string, b: string): number {
  const x = pgMicros(a);
  const y = pgMicros(b);
  return x === y ? 0 : x < y ? -1 : 1;
}

/** `order by at desc, id desc`; uuids compare like their lowercase text. */
function newestFirst(a: { at: string; id: string }, b: { at: string; id: string }): number {
  const byTime = byMicros(b.at, a.at);
  if (byTime !== 0) return byTime;
  return a.id === b.id ? 0 : a.id < b.id ? 1 : -1;
}

/** `(at, id) < (cursorAt, cursorId)`, compared at full precision as Postgres does. */
function beforeCursor(
  row: { at: string; id: string },
  cursorAt: string | null,
  cursorId: string | null,
): boolean {
  if (cursorAt === null || cursorId === null) return true;
  const byTime = byMicros(row.at, cursorAt);
  return byTime !== 0 ? byTime < 0 : row.id < cursorId;
}

class SqlError extends Error {}

export interface FakeAuditRpcClientDeps {
  readonly clock: Clock;
  readonly ids: IdGenerator;
}

/**
 * In-process stand-in for the audit SQL functions, behaving as the service role sees them: argument
 * shapes are validated with the same strictness PostgREST applies, rows come back snake_cased,
 * errors use the `CODE: message` convention, and timestamps are stored and compared like
 * Postgres does (microsecond comparisons, keyset keys truncated to milliseconds on write). Lets
 * the Supabase adapters run the contract suites without a database; auth rules themselves are
 * proven by pgTAP.
 */
export class FakeAuditRpcClient implements RpcClient {
  readonly calls: { readonly fn: string; readonly args: Readonly<Record<string, unknown>> }[] = [];
  readonly entries: AuditEntryRow[] = [];
  readonly sessions: ImpersonationSessionRow[] = [];
  /** Simulates `auth.uid()` for the impersonation functions. */
  currentUserId: string | null = null;
  /** When set, the next call fails with this error instead of running. */
  failNextWith: RpcFailure | null = null;

  constructor(private readonly deps: FakeAuditRpcClientDeps) {}

  rpc(fn: string, args: Readonly<Record<string, unknown>> = {}): Promise<RpcResponse> {
    this.calls.push({ fn, args });
    if (this.failNextWith) {
      const error = this.failNextWith;
      this.failNextWith = null;
      return Promise.resolve({ data: null, error });
    }
    try {
      return Promise.resolve({ data: this.dispatch(fn, args), error: null });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      return Promise.resolve({
        data: null,
        error: { message, code: cause instanceof SqlError ? 'P0001' : '42883' },
      });
    }
  }

  private dispatch(fn: string, args: Readonly<Record<string, unknown>>): unknown {
    switch (fn) {
      case 'audit_record':
        return this.record(RecordArgs.parse(args));
      case 'audit_list_entries':
        return this.listEntries(ListArgs.parse(args));
      case 'audit_purge_expired':
        return this.purge(PurgeArgs.parse(args));
      case 'audit_start_impersonation':
        return this.startImpersonation(StartArgs.parse(args));
      case 'audit_end_impersonation':
        return this.endImpersonation(EndArgs.parse(args));
      case 'audit_list_impersonation_sessions':
        return this.listSessions(ListSessionsArgs.parse(args));
      default:
        throw new Error(`function public.${fn} does not exist`);
    }
  }

  /**
   * Models another module's SQL function calling `app.audit_append` inside its own transaction.
   * `occurred_at` is then that transaction's `now()`: it may carry microseconds and several rows
   * share it. The real function truncates it to milliseconds like every other write.
   */
  appendFromSql(row: Omit<AuditEntryRow, 'id' | 'diff'>): AuditEntryRow {
    return this.append(row);
  }

  /** `app.audit_append`: dedupe on (event_id, action), computed diff, millisecond keyset key. */
  private append(row: Omit<AuditEntryRow, 'id' | 'diff'>): AuditEntryRow {
    if (row.event_id !== null) {
      const existing = this.entries.find(
        (e) => e.event_id === row.event_id && e.action === row.action,
      );
      if (existing) return existing;
    }
    const stored: AuditEntryRow = {
      ...row,
      id: this.deps.ids.next(),
      diff: computeShallowDiff(row.before, row.after),
      occurred_at: truncateToMillis(row.occurred_at),
    };
    this.entries.push(stored);
    return stored;
  }

  private record(a: z.output<typeof RecordArgs>): AuditEntryRow {
    return this.append({
      organization_id: a.p_organization_id,
      actor_id: a.p_actor_id,
      actor_type: a.p_actor_type,
      action: a.p_action,
      subject_type: a.p_subject_type,
      subject_id: a.p_subject_id,
      before: a.p_before,
      after: a.p_after,
      ip: a.p_ip,
      device: a.p_device,
      correlation_id: a.p_correlation_id,
      event_id: a.p_event_id,
      occurred_at: pgTimestamp(new Date(a.p_occurred_at)),
    });
  }

  private listEntries(a: z.output<typeof ListArgs>): AuditEntryRow[] {
    if (a.p_scope === 'organization' && a.p_organization_id === null) {
      throw new SqlError('VALIDATION_FAILED: organization required');
    }
    return this.entries
      .filter((e) => a.p_scope !== 'organization' || e.organization_id === a.p_organization_id)
      .filter((e) => a.p_scope !== 'platform' || e.organization_id === null)
      .filter((e) => a.p_id === null || e.id === a.p_id)
      .filter((e) => a.p_actor_id === null || e.actor_id === a.p_actor_id)
      .filter((e) => a.p_actor_type === null || e.actor_type === a.p_actor_type)
      .filter((e) => a.p_action === null || e.action === a.p_action)
      .filter((e) => a.p_action_prefix === null || e.action.startsWith(a.p_action_prefix))
      .filter((e) => a.p_subject_type === null || e.subject_type === a.p_subject_type)
      .filter((e) => a.p_subject_id === null || e.subject_id === a.p_subject_id)
      .filter((e) => a.p_correlation_id === null || e.correlation_id === a.p_correlation_id)
      .filter((e) => a.p_from === null || byMicros(e.occurred_at, a.p_from) >= 0)
      .filter((e) => a.p_to === null || byMicros(e.occurred_at, a.p_to) < 0)
      .filter((e) =>
        beforeCursor({ at: e.occurred_at, id: e.id }, a.p_cursor_occurred_at, a.p_cursor_id),
      )
      .sort((x, y) => newestFirst({ at: x.occurred_at, id: x.id }, { at: y.occurred_at, id: y.id }))
      .slice(0, a.p_limit);
  }

  private purge(a: z.output<typeof PurgeArgs>): number {
    if (
      a.p_default_days < MIN_RETENTION_DAYS ||
      a.p_financial_days < MIN_FINANCIAL_RETENTION_DAYS
    ) {
      throw new SqlError('AUDIT_RETENTION_BELOW_MINIMUM: retention floors apply');
    }
    const limit = a.p_limit ?? 10_000;
    if (limit < 1 || limit > 100_000) {
      throw new SqlError('VALIDATION_FAILED: limit must be between 1 and 100000');
    }
    const now = this.deps.clock.now();
    // `occurred_at < now() - interval`, oldest first, at most `p_limit` rows per call
    const expired = this.entries
      .filter((e) => {
        const days = isFinancialAction(e.action) ? a.p_financial_days : a.p_default_days;
        return byMicros(e.occurred_at, pgTimestamp(new Date(now.getTime() - days * DAY_MS))) < 0;
      })
      .sort((x, y) => byMicros(x.occurred_at, y.occurred_at))
      .slice(0, limit);
    for (const row of expired) this.entries.splice(this.entries.indexOf(row), 1);
    if (expired.length > 0) {
      this.append({
        organization_id: null,
        actor_id: null,
        actor_type: 'system',
        action: AUDIT_ACTIONS.purged,
        subject_type: AUDIT_SUBJECT_TYPES.auditLog,
        subject_id: 'retention',
        before: null,
        after: {
          deleted: expired.length,
          defaultDays: a.p_default_days,
          financialDays: a.p_financial_days,
        },
        ip: null,
        device: null,
        correlation_id: `purge-${now.toISOString()}`,
        event_id: null,
        occurred_at: pgTimestamp(now),
      });
    }
    return expired.length;
  }

  private requireAdmin(): string {
    if (this.currentUserId === null) throw new SqlError('UNAUTHENTICATED: sign in');
    return this.currentUserId;
  }

  private startImpersonation(a: z.output<typeof StartArgs>): ImpersonationSessionRow {
    const admin = this.requireAdmin();
    if (admin === a.p_target_user_id) throw new SqlError('AUDIT_SELF_IMPERSONATION: no');
    const now = this.deps.clock.now();
    const row: ImpersonationSessionRow = {
      id: this.deps.ids.next(),
      admin_user_id: admin,
      organization_id: a.p_organization_id,
      target_user_id: a.p_target_user_id,
      consent_reference: a.p_consent_reference,
      reason: a.p_reason,
      status: 'active',
      // `date_trunc('milliseconds', now())`: the keyset key, like audit_entries.occurred_at
      started_at: truncateToMillis(pgTimestamp(now)),
      expires_at: pgTimestamp(new Date(now.getTime() + a.p_max_minutes * 60_000)),
      ended_at: null,
      ended_by: null,
      ip: a.p_ip,
      device: a.p_device,
      version: 1,
    };
    this.sessions.push(row);
    this.append({
      organization_id: row.organization_id,
      actor_id: admin,
      actor_type: 'user',
      action: AUDIT_ACTIONS.impersonationStarted,
      subject_type: AUDIT_SUBJECT_TYPES.user,
      subject_id: row.target_user_id,
      before: null,
      after: {
        sessionId: row.id,
        consentReference: row.consent_reference,
        reason: row.reason,
        expiresAt: row.expires_at,
      },
      ip: row.ip,
      device: row.device,
      correlation_id: a.p_correlation_id,
      event_id: null,
      occurred_at: row.started_at,
    });
    return row;
  }

  private endImpersonation(a: z.output<typeof EndArgs>): ImpersonationSessionRow {
    const admin = this.requireAdmin();
    const index = this.sessions.findIndex((s) => s.id === a.p_session_id);
    const row = this.sessions[index];
    if (!row) throw new SqlError('AUDIT_IMPERSONATION_NOT_FOUND: no such session');
    const now = this.deps.clock.now();
    if (row.status !== 'active' || Date.parse(row.expires_at) <= now.getTime()) {
      throw new SqlError('AUDIT_IMPERSONATION_NOT_ACTIVE: already ended or expired');
    }
    const ended: ImpersonationSessionRow = {
      ...row,
      status: 'ended',
      ended_at: pgTimestamp(now),
      ended_by: admin,
      version: row.version + 1,
    };
    this.sessions[index] = ended;
    this.append({
      organization_id: row.organization_id,
      actor_id: admin,
      actor_type: 'user',
      action: AUDIT_ACTIONS.impersonationEnded,
      subject_type: AUDIT_SUBJECT_TYPES.user,
      subject_id: row.target_user_id,
      before: { sessionId: row.id, status: 'active' },
      after: { sessionId: row.id, status: 'ended' },
      ip: null,
      device: null,
      correlation_id: a.p_correlation_id,
      event_id: null,
      occurred_at: pgTimestamp(now),
    });
    return ended;
  }

  private listSessions(a: z.output<typeof ListSessionsArgs>): ImpersonationSessionRow[] {
    const now = this.deps.clock.now().getTime();
    return this.sessions
      .filter((s) => a.p_organization_id === null || s.organization_id === a.p_organization_id)
      .filter((s) => a.p_id === null || s.id === a.p_id)
      .filter((s) => a.p_admin_user_id === null || s.admin_user_id === a.p_admin_user_id)
      .filter((s) => a.p_target_user_id === null || s.target_user_id === a.p_target_user_id)
      .filter((s) => !a.p_active_only || (s.status === 'active' && Date.parse(s.expires_at) > now))
      .filter((s) =>
        beforeCursor({ at: s.started_at, id: s.id }, a.p_cursor_started_at, a.p_cursor_id),
      )
      .sort((x, y) => newestFirst({ at: x.started_at, id: x.id }, { at: y.started_at, id: y.id }))
      .slice(0, a.p_limit);
  }
}
