import { SequentialIdGenerator, asId, createActorContext, type ActorContext } from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { NotificationErrors } from '../../domain/errors';
import { defaultPreference } from '../../domain/preferences';
import { PUSH_RECEIPT_DELAY_MS } from '../../domain/push';
import { TemplateRegistry, defineTemplate } from '../../domain/templates';
import {
  createInMemoryNotifications,
  createNotificationsModule,
  type InMemoryNotifications,
} from '../../infrastructure/factories';
import { createSystemContext, requireDispatchAccess } from '../access';
import { RECEIPT_GIVE_UP_MS } from './process-receipts';

const TOKEN_A = 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]';
const TOKEN_A2 = 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaa2]';
const TOKEN_B = 'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]';
const PRODUCT = '22222222-2222-4222-8222-222222222222';
const DRAW = '33333333-3333-4333-8333-333333333333';
const userA = WELL_KNOWN.ownerA;
const userB = WELL_KNOWN.ownerB;
const START = '2026-04-01T09:17:00.000Z';

describe('worker jobs', () => {
  let harness = createTestHarness({ now: START });
  let module: InMemoryNotifications;
  let system: ActorContext;
  let ids = new SequentialIdGenerator();

  beforeEach(async () => {
    harness = createTestHarness({ now: START });
    ids = new SequentialIdGenerator();
    module = createInMemoryNotifications({ clock: harness.clock, ids, logger: harness.logger });
    system = createSystemContext(harness.clock, harness.logger);
    module.fakes.organizations.set({
      id: WELL_KNOWN.organizationA,
      name: 'Chai Point',
      timezone: 'Asia/Kolkata',
    });
    module.fakes.contacts.set({ userId: userA, locale: 'en-IN' });
    module.fakes.contacts.set({ userId: userB, locale: 'hi-IN' });
    for (const [userId, token] of [
      [userA, TOKEN_A],
      [userA, TOKEN_A2],
      [userB, TOKEN_B],
    ] as const) {
      await module.fakes.pushTokens.register({
        id: ids.next(),
        userId,
        token,
        platform: 'android',
        deviceId: null,
        appVersion: null,
        at: harness.clock.now(),
      });
    }
  });

  async function stockLow(userId: typeof userA, productId = PRODUCT) {
    return module.service.notify({
      templateKey: 'stock.low',
      params: {
        organizationId: WELL_KNOWN.organizationA,
        productId,
        variantId: null,
        productName: `Item ${productId.slice(0, 4)}`,
        quantityOnHand: { scaled: '1000', unit: 'pcs' },
        reorderLevel: { scaled: '5000', unit: 'pcs' },
      },
      userId,
      organizationId: WELL_KNOWN.organizationA,
      dedupeKey: `stock.low:${productId}:${userId}`,
    });
  }

  it('guards jobs behind the dispatch permission or the service role', () => {
    expect(requireDispatchAccess(system).ok).toBe(true);
    const granted = createActorContext({
      actorId: userA,
      permissions: ['notification.dispatch'],
      clock: harness.clock,
      logger: harness.logger,
    });
    expect(requireDispatchAccess(granted).ok).toBe(true);
    const denied = createActorContext({
      actorId: userA,
      permissions: ['invoice.view'],
      clock: harness.clock,
      logger: harness.logger,
    });
    expect(!requireDispatchAccess(denied).ok && requireDispatchAccess(denied)).toMatchObject({
      ok: false,
    });
    const anonymous = createActorContext({ clock: harness.clock, logger: harness.logger });
    expect(requireDispatchAccess(anonymous).ok).toBe(false);
  });

  describe('SendPending', () => {
    it('sends scheduled notifications once due and retries transient failures', async () => {
      await module.fakes.preferences.upsert([
        {
          ...defaultPreference(userA, 'orders'),
          quietHours: { start: '22:00', end: '07:00' },
          timezone: 'Asia/Kolkata',
        },
      ]);
      harness.clock.set('2026-04-01T17:00:00.000Z');
      await module.service.notify({
        templateKey: 'order.status_changed',
        params: {
          orderId: PRODUCT,
          organizationName: 'Chai Point',
          toStatus: 'packed',
          trackingUrl: null,
        },
        userId: userA,
      });
      module.fakes.push.failToken(TOKEN_B, 'MessageRateExceeded');
      await module.service.notify({
        templateKey: 'order.status_changed',
        params: {
          orderId: PRODUCT,
          organizationName: 'Chai Point',
          toStatus: 'packed',
          trackingUrl: null,
        },
        userId: userB,
      });
      module.fakes.push.sent.length = 0;

      const tooEarly = await module.useCases.sendPending.execute({}, system);
      // Only B's rate-limited delivery is due right now; A waits for 07:00 IST.
      expect(tooEarly.ok && tooEarly.value).toMatchObject({ processed: 1, requeued: 1 });
      harness.clock.set('2026-04-02T01:30:00.000Z');
      module.fakes.push.failToken(TOKEN_B, 'Unknown');
      const due = await module.useCases.sendPending.execute({}, system);
      expect(due.ok && due.value).toMatchObject({ processed: 2, sent: 2, failed: 1, requeued: 0 });
      expect(module.fakes.push.sent.map((m) => m.to).sort()).toEqual(
        [TOKEN_A, TOKEN_A2, TOKEN_B, TOKEN_B].sort(),
      );
      const again = await module.useCases.sendPending.execute({}, system);
      expect(again.ok && again.value.processed).toBe(0);
      const denied = await module.useCases.sendPending.execute(
        {},
        createActorContext({ actorId: userA, clock: harness.clock, logger: harness.logger }),
      );
      expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    });

    it('ignores digest templates and respects the limit', async () => {
      await stockLow(userA);
      harness.clock.set('2026-04-01T10:00:00.000Z');
      const report = await module.useCases.sendPending.execute({ limit: 5 }, system);
      expect(report.ok && report.value.processed).toBe(0);
      expect(module.fakes.push.sent).toHaveLength(0);
    });
  });

  describe('SendDigests', () => {
    it('groups due digest notifications per user into one push per device', async () => {
      await stockLow(userA, PRODUCT);
      await stockLow(userA, '44444444-4444-4444-8444-444444444444');
      await stockLow(userA, '55555555-5555-4555-8555-555555555555');
      await stockLow(userA, '66666666-6666-4666-8666-666666666666');
      await stockLow(userB, PRODUCT);
      const early = await module.useCases.sendDigests.execute({}, system);
      expect(early.ok && early.value.processed).toBe(0);

      harness.clock.set('2026-04-01T10:00:00.000Z');
      const report = await module.useCases.sendDigests.execute({}, system);
      expect(report.ok && report.value).toMatchObject({ processed: 5, sent: 9, failed: 0 });
      expect(module.fakes.push.sent).toHaveLength(3);
      const forA = module.fakes.push.sent.filter((m) => m.to.startsWith('ExponentPushToken[a'));
      expect(forA).toHaveLength(2);
      expect(forA[0]).toMatchObject({
        title: '4 new updates',
        data: { count: 4, deepLink: '/notifications' },
      });
      expect(forA[0]?.body).toContain('Low stock');
      expect(forA[0]?.body).toContain('and 1 more');
      const forB = module.fakes.push.sent.find((m) => m.to === TOKEN_B);
      expect(forB).toMatchObject({ title: '1 नया अपडेट' });
      expect(forB?.data.batchId).toBeDefined();

      const inboxA = await module.fakes.store.listInbox(userA, { limit: 10 }, harness.clock.now());
      expect(inboxA.ok && inboxA.value.items.every((n) => n.batchId !== null)).toBe(true);
      expect(inboxA.ok && new Set(inboxA.value.items.map((n) => n.batchId)).size).toBe(1);
      const deliveries = await module.fakes.store.findByNotification(
        inboxA.ok
          ? (inboxA.value.items[0]?.id ?? asId<'NotificationId'>(''))
          : asId<'NotificationId'>(''),
      );
      expect(
        deliveries.ok && deliveries.value.filter((d) => d.channel === 'push').map((d) => d.status),
      ).toEqual(['sent', 'sent']);
      const again = await module.useCases.sendDigests.execute({}, system);
      expect(again.ok && again.value.processed).toBe(0);
    });

    it('sends non-push channels of batched notifications individually', async () => {
      // No shipped digest template emails, so a test-only registry adds email to invoice.overdue.
      const withEmail = defineTemplate('invoice.overdue', 1, {
        category: 'invoices',
        channels: ['push', 'in_app', 'email'],
        digest: { windowMinutes: 60 },
        params: {
          safeParse: (input: unknown) => ({
            success: true as const,
            data: input as { invoiceId: string },
          }),
        },
        render: (p) => ({
          title: 'Invoice overdue',
          body: `Invoice ${p.invoiceId}`,
          deepLink: null,
          data: {},
        }),
      });
      const custom = createNotificationsModule({
        ...module.handlerDeps,
        notifications: module.fakes.store,
        deliveries: module.fakes.store,
        pushTokens: module.fakes.pushTokens,
        preferences: module.fakes.preferences,
        contacts: module.fakes.contacts,
        push: module.fakes.push,
        email: module.fakes.email,
        sms: module.fakes.sms,
        whatsapp: module.fakes.whatsapp,
        clock: harness.clock,
        ids,
        logger: harness.logger,
        templates: new TemplateRegistry([withEmail]),
      });
      module.fakes.contacts.set({ userId: userA, email: 'a@example.com' });
      await module.fakes.preferences.upsert([
        { ...defaultPreference(userA, 'invoices'), email: true },
      ]);
      const scheduled = await custom.service.notify({
        templateKey: 'invoice.overdue',
        params: {
          organizationId: WELL_KNOWN.organizationA,
          invoiceId: PRODUCT,
          invoiceNumber: null,
          outstanding: { amount: '1', currency: 'INR' },
          dueAt: START,
        },
        userId: userA,
      });
      expect(scheduled.ok && scheduled.value.results[0]?.channels).toEqual([
        'in_app',
        'push',
        'email',
      ]);
      harness.clock.set('2026-04-01T10:00:00.000Z');
      const report = await custom.useCases.sendDigests.execute({}, system);
      expect(report.ok && report.value).toMatchObject({ processed: 1, sent: 3 });
      expect(module.fakes.email.sent).toHaveLength(1);
      expect(module.fakes.email.sent[0]?.subject).toBe('Invoice overdue');
      expect(module.fakes.push.sent.map((m) => m.title)).toEqual(['1 new update', '1 new update']);
    });

    it('is permission-guarded', async () => {
      const denied = await module.useCases.sendDigests.execute(
        {},
        createActorContext({ actorId: userA, clock: harness.clock, logger: harness.logger }),
      );
      expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    });
  });

  describe('ProcessReceipts', () => {
    async function sendOne() {
      const report = await module.service.notify({
        templateKey: 'order.status_changed',
        params: {
          orderId: PRODUCT,
          organizationName: 'Chai Point',
          toStatus: 'packed',
          trackingUrl: null,
        },
        userIds: [userA, userB],
      });
      if (!report.ok) throw new Error('notify failed');
      return report.value.results.map((r) => r.notificationId ?? asId<'NotificationId'>(''));
    }

    it('waits 15 minutes, then settles deliveries and drops dead tokens', async () => {
      const [a, b] = await sendOne();
      const ticketOf = async (token: string) => {
        const rows = await module.fakes.store.findByNotification(a ?? asId<'NotificationId'>(''));
        const rowsB = await module.fakes.store.findByNotification(b ?? asId<'NotificationId'>(''));
        return (
          [...(rows.ok ? rows.value : []), ...(rowsB.ok ? rowsB.value : [])].find(
            (d) => d.recipient === token,
          )?.providerMessageId ?? ''
        );
      };
      module.fakes.push.setReceipt(await ticketOf(TOKEN_A2), {
        id: await ticketOf(TOKEN_A2),
        status: 'error',
        error: 'DeviceNotRegistered',
        message: 'gone',
      });
      module.fakes.push.setReceipt(await ticketOf(TOKEN_B), {
        id: await ticketOf(TOKEN_B),
        status: 'error',
        error: 'MessageTooBig',
        message: 'big',
      });

      const early = await module.useCases.processReceipts.execute({}, system);
      expect(early.ok && early.value).toEqual({
        checked: 0,
        delivered: 0,
        failed: 0,
        invalidTokens: 0,
        pending: 0,
      });
      harness.clock.advance(PUSH_RECEIPT_DELAY_MS);
      const report = await module.useCases.processReceipts.execute({}, system);
      expect(report.ok && report.value).toEqual({
        checked: 3,
        delivered: 1,
        failed: 1,
        invalidTokens: 1,
        pending: 0,
      });
      expect(module.fakes.push.receiptRequests).toHaveLength(1);
      expect(module.fakes.push.receiptRequests[0]).toHaveLength(3);
      const active = await module.fakes.pushTokens.findActiveByUsers([userA, userB]);
      expect(active.ok && active.value.map((t) => t.token).sort()).toEqual([TOKEN_A, TOKEN_B]);
      const rowsA = await module.fakes.store.findByNotification(a ?? asId<'NotificationId'>(''));
      expect(
        rowsA.ok &&
          rowsA.value.filter((d) => d.channel === 'push').map((d) => [d.recipient, d.status]),
      ).toEqual([
        [TOKEN_A, 'delivered'],
        [TOKEN_A2, 'invalid_token'],
      ]);
      const again = await module.useCases.processReceipts.execute({}, system);
      expect(again.ok && again.value.checked).toBe(0);
    });

    it('keeps waiting for missing receipts and gives up after a day', async () => {
      await sendOne();
      const sender = module.fakes.push;
      const originalGet = sender.getReceipts.bind(sender);
      sender.getReceipts = (requested) => {
        sender.receiptRequests.push([...requested]);
        return Promise.resolve({ ok: true, value: [] });
      };
      harness.clock.advance(PUSH_RECEIPT_DELAY_MS);
      const pending = await module.useCases.processReceipts.execute({}, system);
      expect(pending.ok && pending.value).toMatchObject({ checked: 3, pending: 3 });
      harness.clock.advance(RECEIPT_GIVE_UP_MS);
      const gaveUp = await module.useCases.processReceipts.execute({}, system);
      expect(gaveUp.ok && gaveUp.value).toMatchObject({ checked: 3, pending: 0, delivered: 0 });
      const nothingLeft = await module.useCases.processReceipts.execute({}, system);
      expect(nothingLeft.ok && nothingLeft.value.checked).toBe(0);
      sender.getReceipts = originalGet;
    });

    it('propagates a receipt transport failure', async () => {
      await sendOne();
      harness.clock.advance(PUSH_RECEIPT_DELAY_MS);
      const sender = module.fakes.push;
      sender.getReceipts = () =>
        Promise.resolve({
          ok: false,
          error: NotificationErrors.ReceiptFetchFailed({ status: 500 }),
        });
      const failed = await module.useCases.processReceipts.execute({}, system);
      expect(!failed.ok && failed.error.code).toBe('NOTIFICATION_RECEIPT_FETCH_FAILED');
    });
  });

  describe('ScheduleDrawReminders', () => {
    const input = {
      drawId: DRAW,
      organizationId: WELL_KNOWN.organizationA,
      scheduledAt: '2026-04-02T12:00:00.000Z',
    };

    it('schedules one reminder per participant an hour before the draw and is idempotent', async () => {
      module.fakes.participants.add(DRAW, userA);
      module.fakes.participants.add(DRAW, userB);
      const first = await module.useCases.scheduleDrawReminders.execute(input, system);
      expect(first.ok && first.value.results.map((r) => r.status)).toEqual([
        'scheduled',
        'scheduled',
      ]);
      const id = first.ok ? first.value.results[0]?.notificationId : null;
      const stored = await module.fakes.store.findById(id ?? asId<'NotificationId'>(''));
      expect(stored.ok && stored.value).toMatchObject({
        scheduledFor: new Date('2026-04-02T11:00:00.000Z'),
        dedupeKey: `draw.reminder:${DRAW}`,
      });
      expect(stored.ok && stored.value?.body).toContain('Chai Point');
      const again = await module.useCases.scheduleDrawReminders.execute(input, system);
      expect(again.ok && again.value.results.map((r) => r.status)).toEqual([
        'deduplicated',
        'deduplicated',
      ]);
      harness.clock.set('2026-04-02T11:00:00.000Z');
      const sent = await module.useCases.sendPending.execute({}, system);
      expect(sent.ok && sent.value).toMatchObject({ processed: 2, sent: 3 });
    });

    it('sends right away when the draw is less than an hour out and skips past draws', async () => {
      module.fakes.participants.add(DRAW, userA);
      const soon = await module.useCases.scheduleDrawReminders.execute(
        { ...input, scheduledAt: '2026-04-01T09:40:00.000Z' },
        system,
      );
      expect(soon.ok && soon.value.results[0]?.status).toBe('dispatched');
      const past = await module.useCases.scheduleDrawReminders.execute(
        {
          ...input,
          drawId: '77777777-7777-4777-8777-777777777777',
          scheduledAt: '2026-04-01T09:00:00.000Z',
        },
        system,
      );
      expect(past.ok && past.value.results).toEqual([]);
      const invalid = await module.useCases.scheduleDrawReminders.execute(
        { ...input, scheduledAt: 'nope' },
        system,
      );
      expect(invalid.ok && invalid.value.results).toEqual([]);
      const denied = await module.useCases.scheduleDrawReminders.execute(
        input,
        createActorContext({ actorId: userA, clock: harness.clock, logger: harness.logger }),
      );
      expect(denied.ok).toBe(false);
    });
  });

  describe('NotifyMemberInvited', () => {
    const input = {
      organizationId: WELL_KNOWN.organizationA,
      userId: userB,
      roleName: 'Cashier',
      invitedByName: 'Asha',
      inviteUrl: 'https://pravah.example/invite/x',
    };

    it('notifies the invitee when the caller can manage the team', async () => {
      module.fakes.contacts.set({ userId: userB, email: 'b@example.com', locale: 'hi-IN' });
      await module.fakes.preferences.upsert([{ ...defaultPreference(userB, 'team'), email: true }]);
      const inviter = createActorContext({
        actorId: userA,
        organizationId: WELL_KNOWN.organizationA,
        permissions: ['team.manage'],
        clock: harness.clock,
        logger: harness.logger,
      });
      const report = await module.useCases.notifyMemberInvited.execute(input, inviter);
      expect(report.ok && report.value.results[0]).toMatchObject({
        userId: userB,
        status: 'dispatched',
        channels: ['in_app', 'push', 'email'],
      });
      expect(module.fakes.email.sent[0]?.subject).toBe('Pravah पर Chai Point से जुड़ें');
      expect(module.fakes.email.sent[0]?.deepLink).toBe('https://pravah.example/invite/x');
      const cashier = createActorContext({
        actorId: userA,
        organizationId: WELL_KNOWN.organizationA,
        permissions: ['pos.use'],
        clock: harness.clock,
        logger: harness.logger,
      });
      const denied = await module.useCases.notifyMemberInvited.execute(input, cashier);
      expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    });
  });
});
