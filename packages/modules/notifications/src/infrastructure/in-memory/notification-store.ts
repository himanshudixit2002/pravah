import { NotificationDispatched, type EventPublisher } from '@pravah/events';
import {
  CommonErrors,
  encodeCursor,
  decodeCursor,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type IdGenerator,
  type Page,
  type UserId,
} from '@pravah/kernel';
import { type Delivery } from '../../domain/delivery';
import { type BatchId, type NotificationId } from '../../domain/ids';
import {
  createNotification,
  isVisible,
  markRead,
  visibleAt,
  type Notification,
} from '../../domain/notification';
import {
  type DeliveryLog,
  type EnqueueCommand,
  type EnqueueResult,
  type InboxQuery,
  type NotificationRepository,
} from '../../domain/ports';

interface InboxCursor {
  readonly v: string;
  readonly id: string;
}

/** Sort key shared by the in-memory and SQL adapters: newest visible first, id as tie-breaker. */
export function compareInbox(a: Notification, b: Notification): number {
  const diff = visibleAt(b).getTime() - visibleAt(a).getTime();
  return diff !== 0 ? diff : b.id < a.id ? -1 : b.id > a.id ? 1 : 0;
}

export function inboxCursorOf(notification: Notification): string {
  return encodeCursor({ v: visibleAt(notification).toISOString(), id: notification.id });
}

/**
 * One store backs both the repository and the delivery log, mirroring the two tables in Postgres.
 * Publishing `NotificationDispatched` happens inside `enqueue`, as the SQL function does.
 */
export class InMemoryNotificationStore implements NotificationRepository, DeliveryLog {
  readonly notifications = new Map<NotificationId, Notification>();
  readonly deliveries = new Map<string, Delivery>();

  constructor(
    private readonly ids: IdGenerator,
    private readonly publisher: EventPublisher | null = null,
  ) {}

  async enqueue(command: EnqueueCommand): AsyncResult<EnqueueResult> {
    const { notification: input } = command;
    if (input.dedupeKey && command.dedupeSince) {
      const since = command.dedupeSince.getTime();
      const existing = [...this.notifications.values()]
        .filter(
          (n) =>
            n.userId === input.userId &&
            n.dedupeKey === input.dedupeKey &&
            n.createdAt.getTime() >= since,
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
      if (existing) {
        return ok({
          notification: existing,
          deliveries: await this.deliveriesOf(existing.id),
          deduplicated: true,
        });
      }
    }
    const notification = createNotification(input);
    this.notifications.set(notification.id, notification);
    const deliveries: Delivery[] = command.deliveries.map((d) => ({
      id: d.id,
      notificationId: notification.id,
      channel: d.channel,
      provider: d.provider,
      recipient: d.recipient,
      providerMessageId: null,
      status: d.status,
      error: null,
      attempts: 0,
      sentAt: d.status === 'delivered' ? notification.createdAt : null,
      receiptCheckedAt: null,
      createdAt: notification.createdAt,
    }));
    for (const d of deliveries) this.deliveries.set(d.id, d);
    if (this.publisher) {
      await this.publisher.publish([
        NotificationDispatched.create(
          {
            notificationId: notification.id,
            userId: notification.userId,
            templateKey: notification.templateKey,
            channels: [...new Set(deliveries.map((d) => d.channel))],
            at: notification.createdAt.toISOString(),
          },
          {
            id: this.ids.next(),
            occurredAt: notification.createdAt,
            organizationId: notification.organizationId,
            correlationId: command.correlationId,
            causationId: command.causationId,
          },
        ),
      ]);
    }
    return ok({ notification, deliveries, deduplicated: false });
  }

  findById(id: NotificationId): AsyncResult<Notification | null> {
    return Promise.resolve(ok(this.notifications.get(id) ?? null));
  }

  listInbox(userId: UserId, query: InboxQuery, now: Date): AsyncResult<Page<Notification>> {
    const cursor = query.cursor ? decodeCursor<InboxCursor>(query.cursor) : null;
    if (query.cursor && !cursor) {
      return Promise.resolve(err(CommonErrors.ValidationFailed({ field: 'cursor' })));
    }
    const rows = [...this.notifications.values()]
      .filter((n) => n.userId === userId && isVisible(n, now))
      .filter((n) => !query.unreadOnly || n.readAt === null)
      .filter((n) => {
        if (!cursor) return true;
        const v = visibleAt(n).toISOString();
        return v < cursor.v || (v === cursor.v && n.id < cursor.id);
      })
      .sort(compareInbox)
      .slice(0, query.limit + 1);
    return Promise.resolve(ok(pageFromRows(rows, query.limit, inboxCursorOf)));
  }

  markRead(userId: UserId, ids: readonly NotificationId[], at: Date): AsyncResult<number> {
    let updated = 0;
    for (const id of ids) {
      const n = this.notifications.get(id);
      if (n?.userId !== userId || n.readAt !== null) continue;
      this.notifications.set(id, markRead(n, at));
      updated += 1;
    }
    return Promise.resolve(ok(updated));
  }

  markAllRead(userId: UserId, at: Date): AsyncResult<number> {
    let updated = 0;
    for (const n of this.notifications.values()) {
      if (n.userId !== userId || n.readAt !== null || !isVisible(n, at)) continue;
      this.notifications.set(n.id, markRead(n, at));
      updated += 1;
    }
    return Promise.resolve(ok(updated));
  }

  unreadCount(userId: UserId, now: Date): AsyncResult<number> {
    let count = 0;
    for (const n of this.notifications.values()) {
      if (n.userId === userId && n.readAt === null && isVisible(n, now)) count += 1;
    }
    return Promise.resolve(ok(count));
  }

  findDue(now: Date, limit: number): AsyncResult<readonly Notification[]> {
    const due = [...this.notifications.values()]
      .filter((n) => n.batchId === null && this.isDue(n, now))
      .sort((a, b) => visibleAt(a).getTime() - visibleAt(b).getTime())
      .slice(0, limit);
    return Promise.resolve(ok(due));
  }

  /**
   * Scheduled rows are due once their time arrives. Immediate rows are dispatched by `notify` itself and
   * only become due again after a failed attempt left a delivery queued (attempts > 0), which keeps a
   * concurrent job from double-sending a row that is being dispatched right now.
   */
  private isDue(n: Notification, now: Date): boolean {
    for (const d of this.deliveries.values()) {
      if (d.notificationId !== n.id || d.status !== 'queued') continue;
      if (n.scheduledFor !== null ? n.scheduledFor.getTime() <= now.getTime() : d.attempts > 0)
        return true;
    }
    return false;
  }

  assignBatch(ids: readonly NotificationId[], batchId: BatchId): AsyncResult<void> {
    for (const id of ids) {
      const n = this.notifications.get(id);
      if (n) this.notifications.set(id, { ...n, batchId });
    }
    return Promise.resolve(ok());
  }

  cancelPending(userId: UserId, dedupeKey: string, now: Date): AsyncResult<number> {
    let removed = 0;
    for (const n of [...this.notifications.values()]) {
      if (n.userId !== userId || n.dedupeKey !== dedupeKey || isVisible(n, now)) continue;
      this.notifications.delete(n.id);
      for (const d of [...this.deliveries.values()]) {
        if (d.notificationId === n.id) this.deliveries.delete(d.id);
      }
      removed += 1;
    }
    return Promise.resolve(ok(removed));
  }

  async findByNotification(notificationId: NotificationId): AsyncResult<readonly Delivery[]> {
    return ok(await this.deliveriesOf(notificationId));
  }

  findQueued(notificationIds: readonly NotificationId[]): AsyncResult<readonly Delivery[]> {
    const wanted = new Set(notificationIds);
    return Promise.resolve(
      ok(
        [...this.deliveries.values()].filter(
          (d) => d.status === 'queued' && wanted.has(d.notificationId),
        ),
      ),
    );
  }

  findAwaitingReceipts(
    provider: string,
    sentBefore: Date,
    limit: number,
  ): AsyncResult<readonly Delivery[]> {
    const rows = [...this.deliveries.values()]
      .filter(
        (d) =>
          d.provider === provider &&
          d.status === 'sent' &&
          d.receiptCheckedAt === null &&
          d.providerMessageId !== null &&
          d.sentAt !== null &&
          d.sentAt.getTime() <= sentBefore.getTime(),
      )
      .sort((a, b) => (a.sentAt?.getTime() ?? 0) - (b.sentAt?.getTime() ?? 0))
      .slice(0, limit);
    return Promise.resolve(ok(rows));
  }

  saveAll(deliveries: readonly Delivery[]): AsyncResult<void> {
    for (const d of deliveries) this.deliveries.set(d.id, d);
    return Promise.resolve(ok());
  }

  private deliveriesOf(notificationId: NotificationId): Promise<Delivery[]> {
    return Promise.resolve(
      [...this.deliveries.values()].filter((d) => d.notificationId === notificationId),
    );
  }
}
