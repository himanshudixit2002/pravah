import {
  ok,
  type ActorContext,
  type AsyncResult,
  type IdGenerator,
  type UserId,
} from '@pravah/kernel';
import { buildDigest } from '../../domain/digest';
import { DEFAULT_LOCALE } from '../../domain/locale';
import { type Notification } from '../../domain/notification';
import {
  type DeliveryLog,
  type NotificationRepository,
  type UserContactLookup,
} from '../../domain/ports';
import { type TemplateRegistry } from '../../domain/templates';
import { requireDispatchAccess } from '../access';
import { type DeliveryDispatcher, type DigestBatch } from '../delivery-dispatcher';
import { DEFAULT_JOB_LIMIT, type JobInput, type JobReport } from './send-pending';

export interface SendDigestsDeps {
  readonly templates: TemplateRegistry;
  readonly notifications: NotificationRepository;
  readonly deliveries: DeliveryLog;
  readonly contacts: UserContactLookup;
  readonly dispatcher: DeliveryDispatcher;
  readonly ids: IdGenerator;
}

/**
 * Job: groups due digest-template notifications per user into one batch, sends a single push per
 * device summarising them, and delivers their other channels individually.
 */
export class SendDigestsUseCase {
  constructor(private readonly deps: SendDigestsDeps) {}

  async execute(input: JobInput, ctx: ActorContext): AsyncResult<JobReport> {
    const access = requireDispatchAccess(ctx);
    if (!access.ok) return access;
    const due = await this.deps.notifications.findDue(
      ctx.clock.now(),
      input.limit ?? DEFAULT_JOB_LIMIT,
    );
    if (!due.ok) return due;
    const batchable = due.value.filter(
      (n) => this.deps.templates.get(n.templateKey)?.digest != null,
    );
    if (batchable.length === 0) {
      return ok({ processed: 0, sent: 0, failed: 0, requeued: 0, invalidTokens: 0 });
    }

    const byUser = new Map<UserId, Notification[]>();
    for (const n of batchable) byUser.set(n.userId, [...(byUser.get(n.userId) ?? []), n]);
    const [queued, contacts] = await Promise.all([
      this.deps.deliveries.findQueued(batchable.map((n) => n.id)),
      this.deps.contacts.findContacts([...byUser.keys()]),
    ]);
    if (!queued.ok) return queued;
    if (!contacts.ok) return contacts;

    const batches: DigestBatch[] = [];
    for (const [userId, items] of byUser) {
      const batchId = this.deps.ids.next<'BatchId'>();
      const assigned = await this.deps.notifications.assignBatch(
        items.map((n) => n.id),
        batchId,
      );
      if (!assigned.ok) return assigned;
      const ids = new Set(items.map((n) => n.id));
      const digest = buildDigest(items, contacts.value.get(userId)?.locale ?? DEFAULT_LOCALE);
      batches.push({
        userId,
        batchId,
        title: digest.title,
        body: digest.body,
        count: items.length,
        deliveries: queued.value.filter((d) => ids.has(d.notificationId) && d.channel === 'push'),
      });
    }

    const pushed = await this.deps.dispatcher.dispatchDigest(batches);
    if (!pushed.ok) return pushed;
    // Email/SMS deliveries of batched notifications are not summarised; they go out one by one.
    const others = await this.deps.dispatcher.dispatch(
      batchable.map((notification) => ({
        notification,
        deliveries: queued.value.filter(
          (d) => d.notificationId === notification.id && d.channel !== 'push',
        ),
      })),
    );
    if (!others.ok) return others;
    return ok({
      processed: batchable.length,
      sent: pushed.value.sent + others.value.sent,
      failed: pushed.value.failed + others.value.failed,
      requeued: pushed.value.requeued + others.value.requeued,
      invalidTokens: pushed.value.invalidTokens + others.value.invalidTokens,
    });
  }
}
