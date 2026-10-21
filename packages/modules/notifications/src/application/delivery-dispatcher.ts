import { ok, type AsyncResult, type Clock, type Logger, type UserId } from '@pravah/kernel';
import {
  recordInvalidToken,
  recordRejected,
  recordSendFailure,
  recordSent,
  type Delivery,
} from '../domain/delivery';
import { type BatchId } from '../domain/ids';
import { type Notification } from '../domain/notification';
import { type RenderedNotification } from '../domain/templates';
import {
  type DeliveryLog,
  type EmailSender,
  type PushSender,
  type PushTokenRepository,
  type SmsSender,
  type WhatsAppSender,
} from '../domain/ports';
import {
  DEFAULT_PUSH_TTL_SECONDS,
  isInvalidTokenError,
  isTransientPushError,
  type PushMessage,
  type PushTicket,
} from '../domain/push';
import { NotificationErrors } from '../domain/errors';
import { deepLinks } from '../domain/deep-links';

export interface DispatchItem {
  readonly notification: Notification;
  readonly deliveries: readonly Delivery[];
}

export interface DigestBatch {
  readonly userId: UserId;
  readonly batchId: BatchId;
  readonly title: string;
  readonly body: string;
  readonly count: number;
  /** Queued push deliveries of every notification in the batch. */
  readonly deliveries: readonly Delivery[];
}

export interface DispatchSummary {
  readonly sent: number;
  readonly failed: number;
  readonly requeued: number;
  readonly invalidTokens: number;
}

export interface DeliveryDispatcherDeps {
  readonly push: PushSender;
  readonly email: EmailSender;
  readonly sms: SmsSender;
  readonly whatsapp: WhatsAppSender;
  readonly deliveries: DeliveryLog;
  readonly pushTokens: PushTokenRepository;
  readonly clock: Clock;
  readonly logger: Logger;
}

interface PushEntry {
  readonly delivery: Delivery;
  readonly message: PushMessage;
}

const emptySummary: DispatchSummary = { sent: 0, failed: 0, requeued: 0, invalidTokens: 0 };

function add(a: DispatchSummary, b: Partial<DispatchSummary>): DispatchSummary {
  return {
    sent: a.sent + (b.sent ?? 0),
    failed: a.failed + (b.failed ?? 0),
    requeued: a.requeued + (b.requeued ?? 0),
    invalidTokens: a.invalidTokens + (b.invalidTokens ?? 0),
  };
}

/**
 * Turns queued deliveries into provider calls and records what happened. Push goes out in one call
 * (the sender chunks it), the other channels one message at a time. Nothing here throws: per-message
 * failures become delivery states, transport failures leave deliveries queued for the next run.
 */
export class DeliveryDispatcher {
  constructor(private readonly deps: DeliveryDispatcherDeps) {}

  get providers(): { push: string; email: string; sms: string; whatsapp: string } {
    return {
      push: this.deps.push.provider,
      email: this.deps.email.provider,
      sms: this.deps.sms.provider,
      whatsapp: this.deps.whatsapp.provider,
    };
  }

  /**
   * Sends a rendered message to a bare address: for people without an account (invitees), whose
   * delivery cannot be anchored to an inbox row. Returns the provider message id.
   */
  async sendDirect(
    channel: 'email' | 'sms' | 'whatsapp',
    recipient: string,
    rendered: RenderedNotification,
  ): AsyncResult<string> {
    const text = rendered.deepLink ? `${rendered.body}\n\n${rendered.deepLink}` : rendered.body;
    const sent =
      channel === 'email'
        ? await this.deps.email.send({
            to: recipient,
            subject: rendered.title,
            text,
            deepLink: rendered.deepLink,
          })
        : channel === 'sms'
          ? await this.deps.sms.send({ to: recipient, text: `${rendered.title}: ${text}` })
          : await this.deps.whatsapp.send({ to: recipient, text: `${rendered.title}: ${text}` });
    return sent.ok ? ok(sent.value.providerMessageId) : sent;
  }

  async dispatch(items: readonly DispatchItem[]): AsyncResult<DispatchSummary> {
    const pushEntries: PushEntry[] = [];
    const others: { delivery: Delivery; notification: Notification }[] = [];
    for (const { notification, deliveries } of items) {
      for (const delivery of deliveries) {
        if (delivery.status !== 'queued') continue;
        if (delivery.channel === 'push' && delivery.recipient) {
          pushEntries.push({
            delivery,
            message: this.pushMessage(delivery.recipient, notification),
          });
        } else if (delivery.channel !== 'in_app' && delivery.channel !== 'push') {
          others.push({ delivery, notification });
        }
      }
    }
    let summary = await this.sendPush(pushEntries);
    for (const { delivery, notification } of others) {
      summary = add(summary, await this.sendText(delivery, notification));
    }
    return ok(summary);
  }

  /** One push per device summarising a batch; every delivery for that device shares the ticket. */
  async dispatchDigest(batches: readonly DigestBatch[]): AsyncResult<DispatchSummary> {
    const entries: PushEntry[] = [];
    for (const batch of batches) {
      for (const delivery of batch.deliveries) {
        if (delivery.status !== 'queued' || delivery.channel !== 'push' || !delivery.recipient)
          continue;
        entries.push({
          delivery,
          message: {
            to: delivery.recipient,
            title: batch.title,
            body: batch.body,
            data: { batchId: batch.batchId, count: batch.count, deepLink: deepLinks.inbox() },
            priority: 'default',
            channelId: 'default',
            ttlSeconds: DEFAULT_PUSH_TTL_SECONDS,
          },
        });
      }
    }
    // The provider sees one message per device; its ticket is then copied onto every delivery row.
    const byToken = new Map<string, PushEntry[]>();
    for (const entry of entries) {
      const list = byToken.get(entry.message.to) ?? [];
      list.push(entry);
      byToken.set(entry.message.to, list);
    }
    const representatives = [...byToken.values()].map((list) => list[0]).filter(isDefined);
    return ok(await this.sendPush(representatives, (entry) => byToken.get(entry.message.to) ?? []));
  }

  private pushMessage(to: string, notification: Notification): PushMessage {
    const urgent = notification.category === 'security';
    return {
      to,
      title: notification.title,
      body: notification.body,
      data: {
        ...notification.data,
        notificationId: notification.id,
        deepLink: notification.deepLink,
      },
      priority: urgent ? 'high' : 'default',
      channelId: urgent ? 'urgent' : 'default',
      ttlSeconds: DEFAULT_PUSH_TTL_SECONDS,
    };
  }

  private async sendPush(
    entries: readonly PushEntry[],
    expand: (entry: PushEntry) => readonly PushEntry[] = (e) => [e],
  ): Promise<DispatchSummary> {
    if (entries.length === 0) return emptySummary;
    const now = this.deps.clock.now();
    const result = await this.deps.push.send(entries.map((e) => e.message));
    const updated: Delivery[] = [];
    const invalidTokens = new Set<string>();
    let summary = emptySummary;

    if (!result.ok) {
      this.deps.logger.warn('push transport failed', { code: result.error.code });
      for (const entry of entries.flatMap(expand)) {
        const next = recordSendFailure(entry.delivery, result.error.message);
        if (next.ok) {
          updated.push(next.value);
          summary = add(summary, next.value.status === 'queued' ? { requeued: 1 } : { failed: 1 });
        }
      }
    } else {
      entries.forEach((entry, index) => {
        const ticket = result.value[index];
        for (const target of expand(entry)) {
          const outcome = this.applyTicket(target.delivery, ticket, now);
          if (!outcome) continue;
          updated.push(outcome.delivery);
          summary = add(summary, outcome.summary);
          if (outcome.invalidToken) invalidTokens.add(outcome.invalidToken);
        }
      });
    }

    const saved = await this.deps.deliveries.saveAll(updated);
    if (!saved.ok)
      this.deps.logger.error('could not record push outcomes', { code: saved.error.code });
    if (invalidTokens.size > 0) {
      const invalidated = await this.deps.pushTokens.invalidate([...invalidTokens], now);
      if (!invalidated.ok)
        this.deps.logger.error('could not invalidate tokens', { code: invalidated.error.code });
    }
    return summary;
  }

  private applyTicket(
    delivery: Delivery,
    ticket: PushTicket | undefined,
    now: Date,
  ): { delivery: Delivery; summary: Partial<DispatchSummary>; invalidToken?: string } | null {
    if (ticket === undefined) {
      const next = recordSendFailure(delivery, 'provider returned no ticket');
      return next.ok
        ? {
            delivery: next.value,
            summary: next.value.status === 'queued' ? { requeued: 1 } : { failed: 1 },
          }
        : null;
    }
    if (ticket.status === 'ok') {
      const next = recordSent(delivery, ticket.id, now);
      return next.ok ? { delivery: next.value, summary: { sent: 1 } } : null;
    }
    const error = `${ticket.error}: ${ticket.message}`;
    if (isInvalidTokenError(ticket.error)) {
      const next = recordInvalidToken(delivery, error, now);
      return next.ok
        ? {
            delivery: next.value,
            summary: { invalidTokens: 1 },
            ...(delivery.recipient ? { invalidToken: delivery.recipient } : {}),
          }
        : null;
    }
    const next = isTransientPushError(ticket.error)
      ? recordSendFailure(delivery, error)
      : recordRejected(delivery, error);
    return next.ok
      ? {
          delivery: next.value,
          summary: next.value.status === 'queued' ? { requeued: 1 } : { failed: 1 },
        }
      : null;
  }

  private async sendText(
    delivery: Delivery,
    notification: Notification,
  ): Promise<Partial<DispatchSummary>> {
    if (!delivery.recipient) return {};
    const now = this.deps.clock.now();
    const text = notification.deepLink
      ? `${notification.body}\n\n${notification.deepLink}`
      : notification.body;
    const sent =
      delivery.channel === 'email'
        ? await this.deps.email.send({
            to: delivery.recipient,
            subject: notification.title,
            text,
            deepLink: notification.deepLink,
          })
        : delivery.channel === 'sms'
          ? await this.deps.sms.send({
              to: delivery.recipient,
              text: `${notification.title}: ${text}`,
            })
          : await this.deps.whatsapp.send({
              to: delivery.recipient,
              text: `${notification.title}: ${text}`,
            });
    const next = sent.ok
      ? recordSent(delivery, sent.value.providerMessageId, now)
      : sent.error.is(NotificationErrors.ProviderNotConfigured.code)
        ? recordRejected(delivery, sent.error.message)
        : recordSendFailure(delivery, sent.error.message);
    if (!next.ok) return {};
    const saved = await this.deps.deliveries.saveAll([next.value]);
    if (!saved.ok) this.deps.logger.error('could not record delivery', { code: saved.error.code });
    if (next.value.status === 'sent') return { sent: 1 };
    return next.value.status === 'queued' ? { requeued: 1 } : { failed: 1 };
  }
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}
