import { asId, type UserId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { recordSendFailure, recordSent } from '../../domain/delivery';
import { type NewNotification } from '../../domain/notification';
import {
  type DeliveryLog,
  type EnqueueCommand,
  type NewDelivery,
  type NotificationRepository,
} from '../../domain/ports';

export interface NotificationStorage {
  readonly notifications: NotificationRepository;
  readonly deliveries: DeliveryLog;
}

const userA = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001');
const userB = asId<'UserId'>('bbbbbbbb-0000-4000-8000-000000000001');
const now = new Date('2026-04-01T09:00:00.000Z');
let counter = 0;

function uuid(): string {
  counter += 1;
  return `00000000-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`;
}

function notification(userId: UserId, overrides: Partial<NewNotification> = {}): NewNotification {
  return {
    id: asId<'NotificationId'>(uuid()),
    userId,
    organizationId: null,
    templateKey: 'order.status_changed',
    templateVersion: 1,
    category: 'orders',
    title: 'Order update',
    body: 'Your order is packed.',
    deepLink: '/orders/1',
    data: { orderId: '1' },
    createdAt: now,
    scheduledFor: null,
    dedupeKey: null,
    ...overrides,
  };
}

function pushDelivery(token: string): NewDelivery {
  return {
    id: asId<'DeliveryId'>(uuid()),
    channel: 'push',
    provider: 'mock-push',
    recipient: token,
    status: 'queued',
  };
}

const inbox: NewDelivery = {
  id: asId<'DeliveryId'>('00000000-0000-4000-8000-ffffffffffff'),
  channel: 'in_app',
  provider: 'inbox',
  recipient: null,
  status: 'delivered',
};

function command(
  n: NewNotification,
  deliveries: NewDelivery[] = [],
  dedupeSince: Date | null = null,
): EnqueueCommand {
  return {
    notification: n,
    deliveries: deliveries.map((d) => (d === inbox ? { ...d, id: asId<'DeliveryId'>(uuid()) } : d)),
    dedupeSince,
    correlationId: 'contract',
    causationId: null,
  };
}

/** The inbox and delivery log behave identically in memory and on Postgres. */
export const notificationRepositoryContract: ContractSuite<NotificationStorage> = (factory) => {
  it('enqueues a notification with its deliveries and reads it back', async () => {
    const { notifications, deliveries } = await factory();
    const n = notification(userA);
    const result = await notifications.enqueue(
      command(n, [inbox, pushDelivery('ExponentPushToken[a]')]),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.deduplicated).toBe(false);
    expect(result.value.notification.id).toBe(n.id);
    expect(result.value.notification.readAt).toBeNull();
    expect(result.value.deliveries.map((d) => [d.channel, d.status])).toEqual([
      ['in_app', 'delivered'],
      ['push', 'queued'],
    ]);
    const found = await notifications.findById(n.id);
    expect(found.ok && found.value?.title).toBe('Order update');
    const logged = await deliveries.findByNotification(n.id);
    expect(logged.ok && logged.value).toHaveLength(2);
  });

  it('collapses a repeated dedupe key inside the window and not outside it', async () => {
    const { notifications } = await factory();
    const first = notification(userA, { dedupeKey: 'order.status:1:packed' });
    await notifications.enqueue(command(first, [inbox], new Date(now.getTime() - 1000)));
    const second = await notifications.enqueue(
      command(
        notification(userA, { dedupeKey: 'order.status:1:packed' }),
        [inbox],
        new Date(now.getTime() - 1000),
      ),
    );
    expect(second.ok && second.value.deduplicated).toBe(true);
    expect(second.ok && second.value.notification.id).toBe(first.id);
    const other = await notifications.enqueue(
      command(
        notification(userB, { dedupeKey: 'order.status:1:packed' }),
        [inbox],
        new Date(now.getTime() - 1000),
      ),
    );
    expect(other.ok && other.value.deduplicated).toBe(false);
    const later = await notifications.enqueue(
      command(
        notification(userA, { dedupeKey: 'order.status:1:packed' }),
        [inbox],
        new Date(now.getTime() + 1000),
      ),
    );
    expect(later.ok && later.value.deduplicated).toBe(false);
  });

  it('lists the inbox newest first with a working keyset cursor, hiding deferred rows', async () => {
    const { notifications } = await factory();
    const base = now.getTime();
    for (let i = 0; i < 3; i += 1) {
      await notifications.enqueue(
        command(notification(userA, { title: `n${i}`, createdAt: new Date(base + i * 1000) }), [
          inbox,
        ]),
      );
    }
    await notifications.enqueue(
      command(notification(userA, { title: 'future', scheduledFor: new Date(base + 60_000) }), [
        inbox,
      ]),
    );
    await notifications.enqueue(command(notification(userB, { title: 'other' }), [inbox]));
    const at = new Date(base + 5000);
    const page1 = await notifications.listInbox(userA, { limit: 2 }, at);
    expect(page1.ok).toBe(true);
    if (!page1.ok) return;
    expect(page1.value.items.map((n) => n.title)).toEqual(['n2', 'n1']);
    expect(page1.value.nextCursor).not.toBeNull();
    const page2 = await notifications.listInbox(
      userA,
      { limit: 2, cursor: page1.value.nextCursor ?? '' },
      at,
    );
    expect(page2.ok && page2.value.items.map((n) => n.title)).toEqual(['n0']);
    expect(page2.ok && page2.value.nextCursor).toBeNull();
    const later = await notifications.listInbox(userA, { limit: 10 }, new Date(base + 120_000));
    expect(later.ok && later.value.items.map((n) => n.title)).toEqual(['future', 'n2', 'n1', 'n0']);
    const bad = await notifications.listInbox(userA, { limit: 10, cursor: '!!!' }, at);
    expect(bad.ok).toBe(false);
  });

  it('counts and marks unread, ignoring other users and already-read rows', async () => {
    const { notifications } = await factory();
    const a1 = notification(userA);
    const a2 = notification(userA);
    const b1 = notification(userB);
    for (const n of [a1, a2, b1]) await notifications.enqueue(command(n, [inbox]));
    await notifications.enqueue(
      command(notification(userA, { scheduledFor: new Date(now.getTime() + 60_000) }), [inbox]),
    );
    expect(await notifications.unreadCount(userA, now)).toEqual({ ok: true, value: 2 });
    expect(await notifications.markRead(userA, [a1.id, b1.id], now)).toEqual({
      ok: true,
      value: 1,
    });
    expect(await notifications.markRead(userA, [a1.id], now)).toEqual({ ok: true, value: 0 });
    expect(await notifications.unreadCount(userA, now)).toEqual({ ok: true, value: 1 });
    expect(await notifications.unreadCount(userB, now)).toEqual({ ok: true, value: 1 });
    const page = await notifications.listInbox(userA, { limit: 10, unreadOnly: true }, now);
    expect(page.ok && page.value.items.map((n) => n.id)).toEqual([a2.id]);
    expect(await notifications.markAllRead(userA, now)).toEqual({ ok: true, value: 1 });
    expect(await notifications.unreadCount(userA, now)).toEqual({ ok: true, value: 0 });
    expect(await notifications.unreadCount(userB, now)).toEqual({ ok: true, value: 1 });
  });

  it('finds due notifications that still have queued deliveries, oldest first', async () => {
    const { notifications, deliveries } = await factory();
    const past = new Date(now.getTime() - 60_000);
    const due1 = notification(userA, { scheduledFor: past });
    const due2 = notification(userA, { scheduledFor: new Date(now.getTime() - 30_000) });
    const future = notification(userA, { scheduledFor: new Date(now.getTime() + 60_000) });
    const nothingQueued = notification(userA, { scheduledFor: past });
    const batched = notification(userA, { scheduledFor: past });
    const sentAlready = notification(userA, { scheduledFor: past });
    await notifications.enqueue(command(due2, [inbox, pushDelivery('ExponentPushToken[d2]')]));
    await notifications.enqueue(command(due1, [inbox, pushDelivery('ExponentPushToken[d1]')]));
    await notifications.enqueue(command(future, [inbox, pushDelivery('ExponentPushToken[f]')]));
    await notifications.enqueue(command(nothingQueued, [inbox]));
    await notifications.enqueue(command(batched, [inbox, pushDelivery('ExponentPushToken[b]')]));
    const sent = await notifications.enqueue(
      command(sentAlready, [inbox, pushDelivery('ExponentPushToken[s]')]),
    );
    if (!sent.ok) throw new Error('enqueue failed');
    const pushRow = sent.value.deliveries.find((d) => d.channel === 'push');
    if (!pushRow) throw new Error('no push delivery');
    const asSent = recordSent(pushRow, 'ticket-1', now);
    if (!asSent.ok) throw new Error('transition failed');
    await deliveries.saveAll([asSent.value]);
    await notifications.assignBatch([batched.id], asId<'BatchId'>(uuid()));

    // Immediate rows are the service's job; they only come back once a failed attempt left them queued.
    const immediate = notification(userA, { createdAt: new Date(now.getTime() - 90_000) });
    const retry = notification(userA, { createdAt: new Date(now.getTime() - 45_000) });
    await notifications.enqueue(command(immediate, [inbox, pushDelivery('ExponentPushToken[i]')]));
    const retryRow = await notifications.enqueue(
      command(retry, [inbox, pushDelivery('ExponentPushToken[r]')]),
    );
    if (!retryRow.ok) throw new Error('enqueue failed');
    const retryPush = retryRow.value.deliveries.find((d) => d.channel === 'push');
    if (!retryPush) throw new Error('no push delivery');
    const failedOnce = recordSendFailure(retryPush, 'timeout');
    if (!failedOnce.ok) throw new Error('transition failed');
    await deliveries.saveAll([failedOnce.value]);

    const due = await notifications.findDue(now, 10);
    expect(due.ok && due.value.map((n) => n.id)).toEqual([due1.id, retry.id, due2.id]);
    const limited = await notifications.findDue(now, 1);
    expect(limited.ok && limited.value.map((n) => n.id)).toEqual([due1.id]);
    const queued = await deliveries.findQueued([due1.id, due2.id, sentAlready.id]);
    expect(queued.ok && queued.value.map((d) => d.recipient).sort()).toEqual([
      'ExponentPushToken[d1]',
      'ExponentPushToken[d2]',
    ]);
    const awaiting = await deliveries.findAwaitingReceipts('mock-push', now, 10);
    expect(awaiting.ok && awaiting.value.map((d) => d.providerMessageId)).toEqual(['ticket-1']);
    const tooEarly = await deliveries.findAwaitingReceipts(
      'mock-push',
      new Date(now.getTime() - 1),
      10,
    );
    expect(tooEarly.ok && tooEarly.value).toEqual([]);
  });

  it('cancels pending notifications by dedupe key without touching visible ones', async () => {
    const { notifications, deliveries } = await factory();
    const visible = notification(userA, { dedupeKey: 'voucher.expiring:v1' });
    const pending = notification(userA, {
      dedupeKey: 'voucher.expiring:v1',
      scheduledFor: new Date(now.getTime() + 60_000),
    });
    const otherUser = notification(userB, {
      dedupeKey: 'voucher.expiring:v1',
      scheduledFor: new Date(now.getTime() + 60_000),
    });
    await notifications.enqueue(command(visible, [inbox]));
    await notifications.enqueue(command(pending, [inbox, pushDelivery('ExponentPushToken[p]')]));
    await notifications.enqueue(command(otherUser, [inbox]));
    expect(await notifications.cancelPending(userA, 'voucher.expiring:v1', now)).toEqual({
      ok: true,
      value: 1,
    });
    expect(
      (await notifications.findById(pending.id)).ok && (await notifications.findById(pending.id)),
    ).toEqual({ ok: true, value: null });
    expect(await notifications.findById(visible.id)).toMatchObject({
      ok: true,
      value: { id: visible.id },
    });
    expect(await notifications.findById(otherUser.id)).toMatchObject({
      ok: true,
      value: { id: otherUser.id },
    });
    const gone = await deliveries.findByNotification(pending.id);
    expect(gone.ok && gone.value).toEqual([]);
  });
};
