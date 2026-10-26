import { ok, pageFromRows, type AsyncResult, type Page, type PageRequest } from '@pravah/kernel';
import {
  type AdminActionFilter,
  type NewAdminAction,
  type PlatformAdminAction,
} from '../../domain/admin-action';
import { type JobRun, type JobRunCommand, type JobRunFilter } from '../../domain/job-run';
import {
  type FailedOutboxEvent,
  type WebhookLog,
  type WebhookLogFilter,
} from '../../domain/operations';
import {
  type AdminActionLog,
  type AdminWriteMeta,
  type JobRunRepository,
  type OutboxMonitor,
  type RetriedEvent,
  type SystemHealthProbe,
  type WebhookLogReader,
} from '../../domain/ports';
import { type SystemHealthSnapshot } from '../../domain/system-health';
import {
  asPlatformAdminClientLike,
  decodeKeyset,
  encodeKeyset,
  exactlyOne,
  many,
  type PlatformAdminClient,
  type PlatformAdminClientLike,
} from './client';
import {
  AdminActionRowSchema,
  FailedEventRowSchema,
  HealthRowSchema,
  JobRunRowSchema,
  RetriedEventRowSchema,
  WebhookRowSchema,
  toAdminAction,
  toFailedEvent,
  toHealthSnapshot,
  toJobRun,
  toWebhookLog,
} from './rows';

/**
 * Job runs: `admin_record_job` needs a **service-role** client (scheduled jobs); the list is for
 * platform admins on their session. Pass both in an app, or the service client alone in a worker.
 */
export class SupabaseJobRunRepository implements JobRunRepository {
  private readonly client: PlatformAdminClientLike;
  private readonly writer: PlatformAdminClientLike;

  constructor(client: PlatformAdminClient, serviceClient?: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(client);
    this.writer =
      serviceClient === undefined ? this.client : asPlatformAdminClientLike(serviceClient);
  }

  async record(command: JobRunCommand): AsyncResult<JobRun> {
    const args =
      command.phase === 'start'
        ? {
            p_id: command.id,
            p_name: command.name,
            p_status: 'running',
            p_started_at: null,
            p_error: null,
            p_meta: command.meta,
          }
        : {
            p_id: command.id,
            p_name: command.name,
            p_status: command.outcome,
            p_started_at: command.phase === 'complete' ? command.startedAt.toISOString() : null,
            p_error: command.error,
            p_meta: command.meta,
          };
    const row = await exactlyOne(
      this.writer.rpc('admin_record_job', args),
      JobRunRowSchema,
      'admin_record_job',
    );
    return row.ok ? ok(toJobRun(row.value)) : row;
  }

  async list(filter: JobRunFilter, page: PageRequest): AsyncResult<Page<JobRun>> {
    const cursor = decodeKeyset(page.cursor);
    if (!cursor.ok) return cursor;
    const rows = await many(
      this.client.rpc('admin_list_job_runs', {
        p_name: filter.name ?? null,
        p_status: filter.status ?? null,
        p_cursor_at: cursor.value?.at ?? null,
        p_cursor_id: cursor.value?.id ?? null,
        p_limit: page.limit + 1,
      }),
      JobRunRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toJobRun), page.limit, (r) =>
        encodeKeyset(null, r.startedAt, r.id),
      ),
    );
  }
}

/** `admin_system_health()`: guarded SQL over pgmq, the outbox, pg_cron and `admin_jobs`. */
export class SupabaseSystemHealthProbe implements SystemHealthProbe {
  private readonly client: PlatformAdminClientLike;

  constructor(client: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(client);
  }

  async snapshot(): AsyncResult<SystemHealthSnapshot> {
    const row = await exactlyOne(
      this.client.rpc('admin_system_health', {}),
      HealthRowSchema,
      'admin_system_health',
    );
    return row.ok ? ok(toHealthSnapshot(row.value)) : row;
  }
}

export class SupabaseOutboxMonitor implements OutboxMonitor {
  private readonly client: PlatformAdminClientLike;

  constructor(client: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(client);
  }

  async listFailed(page: PageRequest): AsyncResult<Page<FailedOutboxEvent>> {
    const cursor = decodeKeyset(page.cursor);
    if (!cursor.ok) return cursor;
    const rows = await many(
      this.client.rpc('admin_list_failed_events', {
        p_cursor_at: cursor.value?.at ?? null,
        p_cursor_id: cursor.value?.id ?? null,
        p_limit: page.limit + 1,
      }),
      FailedEventRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toFailedEvent), page.limit, (e) =>
        encodeKeyset(null, e.createdAt, e.id),
      ),
    );
  }

  async retry(eventId: string, meta: AdminWriteMeta): AsyncResult<RetriedEvent> {
    const row = await exactlyOne(
      this.client.rpc('admin_retry_event', {
        p_event_id: eventId,
        p_correlation_id: meta.correlationId,
      }),
      RetriedEventRowSchema,
      'admin_retry_event',
    );
    return row.ok ? ok({ eventId: row.value.event_id, requeued: row.value.requeued }) : row;
  }
}

/** Payment webhook logs, read through the guarded `admin_list_webhook_logs`. */
export class SupabaseWebhookLogReader implements WebhookLogReader {
  private readonly client: PlatformAdminClientLike;

  constructor(client: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(client);
  }

  async list(filter: WebhookLogFilter, page: PageRequest): AsyncResult<Page<WebhookLog>> {
    const cursor = decodeKeyset(page.cursor);
    if (!cursor.ok) return cursor;
    const rows = await many(
      this.client.rpc('admin_list_webhook_logs', {
        p_provider: filter.provider ?? null,
        p_event_type: filter.eventType ?? null,
        p_state: filter.state ?? null,
        p_cursor_at: cursor.value?.at ?? null,
        p_cursor_id: cursor.value?.id ?? null,
        p_limit: page.limit + 1,
      }),
      WebhookRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toWebhookLog), page.limit, (w) =>
        encodeKeyset(null, w.receivedAt, w.id),
      ),
    );
  }
}

/** The admin action log: `admin_log_action` (allow-listed) and `admin_list_actions`. */
export class SupabaseAdminActionLog implements AdminActionLog {
  private readonly client: PlatformAdminClientLike;

  constructor(client: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(client);
  }

  async record(action: NewAdminAction, meta: AdminWriteMeta): AsyncResult<PlatformAdminAction> {
    const row = await exactlyOne(
      this.client.rpc('admin_log_action', {
        p_action: action.action,
        p_target_type: action.targetType,
        p_target_id: action.targetId,
        p_organization_id: action.organizationId,
        p_details: action.details,
        p_correlation_id: meta.correlationId,
      }),
      AdminActionRowSchema,
      'admin_log_action',
    );
    return row.ok ? ok(toAdminAction(row.value)) : row;
  }

  async list(filter: AdminActionFilter, page: PageRequest): AsyncResult<Page<PlatformAdminAction>> {
    const cursor = decodeKeyset(page.cursor);
    if (!cursor.ok) return cursor;
    const rows = await many(
      this.client.rpc('admin_list_actions', {
        p_admin_user_id: filter.adminUserId ?? null,
        p_organization_id: filter.organizationId ?? null,
        p_action_prefix: filter.actionPrefix ?? null,
        p_cursor_at: cursor.value?.at ?? null,
        p_cursor_id: cursor.value?.id ?? null,
        p_limit: page.limit + 1,
      }),
      AdminActionRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toAdminAction), page.limit, (a) =>
        encodeKeyset(null, a.at, a.id),
      ),
    );
  }
}
