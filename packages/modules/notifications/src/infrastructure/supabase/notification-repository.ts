import {
  CommonErrors,
  decodeCursor,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type Page,
  type UserId,
} from '@pravah/kernel';
import { type BatchId, type NotificationId } from '../../domain/ids';
import { type Notification } from '../../domain/notification';
import {
  type EnqueueCommand,
  type EnqueueResult,
  type InboxQuery,
  type NotificationRepository,
} from '../../domain/ports';
import { inboxCursorOf } from '../in-memory/notification-store';
import { FUNCTIONS, TABLES, type SupabaseLike } from './client';
import { failed } from './errors';
import {
  EnqueueResultSchema,
  NotificationRowSchema,
  parseRow,
  parseRows,
  toDelivery,
  toNotification,
} from './rows';

const NOTIFICATION_COLUMNS =
  'id, user_id, organization_id, template_key, template_version, category, title, body, deep_link, data, read_at, created_at, scheduled_for, dedupe_key, batch_id';

interface InboxCursor {
  readonly v: string;
  readonly id: string;
}

/**
 * Reads go through RLS-protected tables; the multi-row write (`enqueue`) and the user-scoped
 * mark-read/unread-count paths are SQL functions so the database enforces the rules too.
 */
export class SupabaseNotificationRepository implements NotificationRepository {
  constructor(private readonly db: SupabaseLike) {}

  async enqueue(command: EnqueueCommand): AsyncResult<EnqueueResult> {
    const n = command.notification;
    const { data, error } = await this.db.rpc(FUNCTIONS.enqueue, {
      p_id: n.id,
      p_user_id: n.userId,
      p_organization_id: n.organizationId,
      p_template_key: n.templateKey,
      p_template_version: n.templateVersion,
      p_category: n.category,
      p_title: n.title,
      p_body: n.body,
      p_deep_link: n.deepLink,
      p_data: n.data,
      p_created_at: n.createdAt.toISOString(),
      p_scheduled_for: n.scheduledFor?.toISOString() ?? null,
      p_dedupe_key: n.dedupeKey,
      p_dedupe_since: command.dedupeSince?.toISOString() ?? null,
      p_deliveries: command.deliveries.map((d) => ({
        id: d.id,
        channel: d.channel,
        provider: d.provider,
        recipient: d.recipient,
        status: d.status,
      })),
      p_correlation_id: command.correlationId,
      p_causation_id: command.causationId,
    });
    if (error) return failed(error);
    const parsed = parseRow(EnqueueResultSchema, data);
    if (!parsed.ok) return parsed;
    return ok({
      notification: toNotification(parsed.value.notification),
      deliveries: parsed.value.deliveries.map(toDelivery),
      deduplicated: parsed.value.deduplicated,
    });
  }

  async findById(id: NotificationId): AsyncResult<Notification | null> {
    const { data, error } = await this.db
      .from(TABLES.notifications)
      .select(NOTIFICATION_COLUMNS)
      .eq('id', id)
      .maybeSingle();
    if (error) return failed(error);
    if (data === null || data === undefined) return ok(null);
    const parsed = parseRow(NotificationRowSchema, data);
    return parsed.ok ? ok(toNotification(parsed.value)) : parsed;
  }

  async listInbox(userId: UserId, query: InboxQuery, now: Date): AsyncResult<Page<Notification>> {
    const cursor = query.cursor ? decodeCursor<InboxCursor>(query.cursor) : null;
    if (query.cursor && !cursor) return err(CommonErrors.ValidationFailed({ field: 'cursor' }));
    let request = this.db
      .from(TABLES.notifications)
      .select(NOTIFICATION_COLUMNS)
      .eq('user_id', userId)
      .lte('visible_at', now.toISOString());
    if (query.unreadOnly) request = request.is('read_at', null);
    if (cursor) {
      request = request.or(
        `visible_at.lt.${cursor.v},and(visible_at.eq.${cursor.v},id.lt.${cursor.id})`,
      );
    }
    const { data, error } = await request
      .order('visible_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(query.limit + 1);
    if (error) return failed(error);
    const rows = parseRows(NotificationRowSchema, data);
    if (!rows.ok) return rows;
    return ok(pageFromRows(rows.value.map(toNotification), query.limit, inboxCursorOf));
  }

  async markRead(_userId: UserId, ids: readonly NotificationId[], _at: Date): AsyncResult<number> {
    const { data, error } = await this.db.rpc(FUNCTIONS.markRead, { p_ids: ids });
    if (error) return failed(error);
    return ok(typeof data === 'number' ? data : 0);
  }

  async markAllRead(_userId: UserId, _at: Date): AsyncResult<number> {
    const { data, error } = await this.db.rpc(FUNCTIONS.markAllRead);
    if (error) return failed(error);
    return ok(typeof data === 'number' ? data : 0);
  }

  async unreadCount(_userId: UserId, _now: Date): AsyncResult<number> {
    const { data, error } = await this.db.rpc(FUNCTIONS.unreadCount);
    if (error) return failed(error);
    return ok(typeof data === 'number' ? data : 0);
  }

  async findDue(now: Date, limit: number): AsyncResult<readonly Notification[]> {
    const { data, error } = await this.db.rpc(FUNCTIONS.due, {
      p_now: now.toISOString(),
      p_limit: limit,
    });
    if (error) return failed(error);
    const rows = parseRows(NotificationRowSchema, data);
    return rows.ok ? ok(rows.value.map(toNotification)) : rows;
  }

  async assignBatch(ids: readonly NotificationId[], batchId: BatchId): AsyncResult<void> {
    if (ids.length === 0) return ok();
    const { error } = await this.db
      .from(TABLES.notifications)
      .update({ batch_id: batchId })
      .in('id', ids);
    if (error) return failed(error);
    return ok();
  }

  async cancelPending(userId: UserId, dedupeKey: string, now: Date): AsyncResult<number> {
    const { data, error } = await this.db
      .from(TABLES.notifications)
      .delete()
      .eq('user_id', userId)
      .eq('dedupe_key', dedupeKey)
      .gt('scheduled_for', now.toISOString())
      .select('id');
    if (error) return failed(error);
    return ok(Array.isArray(data) ? data.length : 0);
  }
}
