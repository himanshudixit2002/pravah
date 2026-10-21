import { SequentialIdGenerator, asId, type UserId } from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { NotificationErrors } from '../domain/errors';
import { defaultPreference } from '../domain/preferences';
import {
  createInMemoryNotifications,
  type InMemoryNotifications,
} from '../infrastructure/factories';

const ORDER = '22222222-2222-4222-8222-222222222222';
const TOKEN_A = 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]';
const TOKEN_A2 = 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaa2]';
const TOKEN_B = 'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]';
const userA = WELL_KNOWN.ownerA;
const userB = WELL_KNOWN.ownerB;

// 09:00Z is 14:30 IST: outside any night-time quiet window.
const START = '2026-04-01T09:00:00.000Z';

describe('NotificationService.notify', () => {
  let harness = createTestHarness({ now: START });
  let ids = new SequentialIdGenerator();
  let module: InMemoryNotifications;

  const orderParams = {
    orderId: ORDER,
    organizationName: 'Chai Point',
    toStatus: 'shipped' as const,
    trackingUrl: null,
  };

  async function registerToken(
    userId: UserId,
    token: string,
    platform: 'android' | 'ios' | 'web' = 'android',
  ) {
    await module.fakes.pushTokens.register({
      id: ids.next(),
      userId,
      token,
      platform,
      deviceId: null,
      appVersion: null,
      at: harness.clock.now(),
    });
  }

  beforeEach(async () => {
    harness = createTestHarness({ now: START });
    ids = new SequentialIdGenerator();
    module = createInMemoryNotifications({
      clock: harness.clock,
      ids,
      logger: harness.logger,
      publisher: harness.bus,
    });
    module.fakes.organizations.set({
      id: WELL_KNOWN.organizationA,
      name: 'Chai Point',
      timezone: 'Asia/Kolkata',
    });
    module.fakes.contacts.set({ userId: userA, email: 'a@example.com', locale: 'en-IN' });
    module.fakes.contacts.set({ userId: userB, email: 'b@example.com', locale: 'hi-IN' });
    await registerToken(userA, TOKEN_A);
    await registerToken(userB, TOKEN_B);
  });

  it('writes the inbox row, pushes immediately and publishes NotificationDispatched', async () => {
    const report = await module.service.notify({
      templateKey: 'order.status_changed',
      params: orderParams,
      userId: userA,
      organizationId: WELL_KNOWN.organizationA,
      correlationId: 'corr-1',
    });
    expect(report.ok).toBe(true);
    if (!report.ok) return;
    expect(report.value.results).toHaveLength(1);
    const result = report.value.results[0];
    expect(result).toMatchObject({
      userId: userA,
      status: 'dispatched',
      channels: ['in_app', 'push'],
    });
    expect(result?.notificationId).not.toBeNull();

    const inbox = await module.fakes.store.listInbox(userA, { limit: 10 }, harness.clock.now());
    expect(inbox.ok && inbox.value.items).toHaveLength(1);
    const row = inbox.ok ? inbox.value.items[0] : undefined;
    expect(row).toMatchObject({
      templateKey: 'order.status_changed',
      templateVersion: 1,
      category: 'orders',
      title: 'Order update from Chai Point',
      body: 'Your order has been shipped.',
      deepLink: `/orders/${ORDER}`,
      organizationId: WELL_KNOWN.organizationA,
      scheduledFor: null,
      readAt: null,
    });
    expect(row?.data).toEqual({
      orderId: ORDER,
      status: 'shipped',
      templateKey: 'order.status_changed',
    });

    expect(module.fakes.push.sent).toHaveLength(1);
    expect(module.fakes.push.sent[0]).toMatchObject({
      to: TOKEN_A,
      title: 'Order update from Chai Point',
      priority: 'default',
      channelId: 'default',
    });
    expect(module.fakes.push.sent[0]?.data).toMatchObject({
      deepLink: `/orders/${ORDER}`,
      notificationId: row?.id,
    });

    const deliveries = await module.fakes.store.findByNotification(
      row?.id ?? asId<'NotificationId'>(''),
    );
    expect(
      deliveries.ok && deliveries.value.map((d) => [d.channel, d.status, d.providerMessageId]),
    ).toEqual([
      ['in_app', 'delivered', null],
      ['push', 'sent', 'mock-ticket-1'],
    ]);

    const events = harness.bus.ofName('NotificationDispatched');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({
      userId: userA,
      templateKey: 'order.status_changed',
      channels: ['in_app', 'push'],
    });
    expect(events[0]?.correlationId).toBe('corr-1');
    expect(events[0]?.organizationId).toBe(WELL_KNOWN.organizationA);
  });

  it('renders in the recipient locale and pushes to every active device', async () => {
    await registerToken(userB, 'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbb2]', 'ios');
    await registerToken(userB, 'web-push-subscription', 'web');
    const report = await module.service.notify({
      templateKey: 'order.status_changed',
      params: orderParams,
      userIds: [userB, userA, userB],
    });
    expect(report.ok && report.value.results.map((r) => r.userId)).toEqual([userB, userA]);
    const inboxB = await module.fakes.store.listInbox(userB, { limit: 10 }, harness.clock.now());
    expect(inboxB.ok && inboxB.value.items[0]?.title).toBe('Chai Point से ऑर्डर अपडेट');
    expect(module.fakes.push.sent.map((m) => m.to).sort()).toEqual(
      [TOKEN_A, TOKEN_B, 'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbb2]'].sort(),
    );
  });

  it('sends email when the template and the preference allow it', async () => {
    await module.fakes.preferences.upsert([
      { ...defaultPreference(userA, 'security'), email: true },
    ]);
    const report = await module.service.notify({
      templateKey: 'login.new_device',
      params: { deviceLabel: 'Pixel 9', ipAddress: null, at: START },
      userId: userA,
    });
    expect(report.ok && report.value.results[0]?.channels).toEqual(['in_app', 'push', 'email']);
    expect(module.fakes.email.sent).toHaveLength(1);
    expect(module.fakes.email.sent[0]).toMatchObject({
      to: 'a@example.com',
      subject: 'New sign-in to your account',
      deepLink: '/settings/security',
    });
    expect(module.fakes.email.sent[0]?.text).toContain('/settings/security');
    expect(module.fakes.push.sent[0]).toMatchObject({ priority: 'high', channelId: 'urgent' });
  });

  it('defers to the end of quiet hours in the user time zone and surfaces in the inbox only then', async () => {
    await module.fakes.preferences.upsert([
      {
        ...defaultPreference(userA, 'orders'),
        quietHours: { start: '22:00', end: '07:00' },
        timezone: 'Asia/Kolkata',
      },
    ]);
    harness.clock.set('2026-04-01T17:00:00.000Z'); // 22:30 IST
    const report = await module.service.notify({
      templateKey: 'order.status_changed',
      params: orderParams,
      userId: userA,
    });
    expect(report.ok && report.value.results[0]?.status).toBe('scheduled');
    expect(module.fakes.push.sent).toHaveLength(0);
    const id = report.ok ? report.value.results[0]?.notificationId : null;
    const stored = await module.fakes.store.findById(id ?? asId<'NotificationId'>(''));
    expect(stored.ok && stored.value?.scheduledFor?.toISOString()).toBe('2026-04-02T01:30:00.000Z');
    expect(await module.fakes.store.unreadCount(userA, harness.clock.now())).toEqual({
      ok: true,
      value: 0,
    });
    expect(
      await module.fakes.store.unreadCount(userA, new Date('2026-04-02T01:30:00.000Z')),
    ).toEqual({ ok: true, value: 1 });
  });

  it('lets high-priority templates through quiet hours', async () => {
    await module.fakes.preferences.upsert([
      {
        ...defaultPreference(userA, 'security'),
        quietHours: { start: '22:00', end: '07:00' },
        timezone: 'Asia/Kolkata',
      },
    ]);
    harness.clock.set('2026-04-01T17:00:00.000Z');
    const report = await module.service.notify({
      templateKey: 'login.new_device',
      params: { deviceLabel: null, ipAddress: null, at: START },
      userId: userA,
    });
    expect(report.ok && report.value.results[0]?.status).toBe('dispatched');
    expect(module.fakes.push.sent).toHaveLength(1);
  });

  it('falls back to the organization time zone, then IST, for quiet hours', async () => {
    module.fakes.organizations.set({
      id: WELL_KNOWN.organizationA,
      name: 'Chai Point',
      timezone: 'UTC',
    });
    await module.fakes.preferences.upsert([
      { ...defaultPreference(userA, 'orders'), quietHours: { start: '08:00', end: '10:00' } },
    ]);
    const withOrg = await module.service.notify({
      templateKey: 'order.status_changed',
      params: orderParams,
      userId: userA,
      organizationId: WELL_KNOWN.organizationA,
    });
    expect(withOrg.ok && withOrg.value.results[0]?.status).toBe('scheduled');
    const withoutOrg = await module.service.notify({
      templateKey: 'order.status_changed',
      params: orderParams,
      userId: userA,
    });
    // 09:00Z is 14:30 IST: outside the 08:00-10:00 window in the default zone.
    expect(withoutOrg.ok && withoutOrg.value.results[0]?.status).toBe('dispatched');
  });

  it('holds digest templates until the next window', async () => {
    harness.clock.set('2026-04-01T09:17:00.000Z');
    const report = await module.service.notify({
      templateKey: 'stock.low',
      params: {
        organizationId: WELL_KNOWN.organizationA,
        productId: ORDER,
        variantId: null,
        productName: 'Masala chai',
        quantityOnHand: { scaled: '2000', unit: 'pcs' },
        reorderLevel: { scaled: '10000', unit: 'pcs' },
      },
      userId: userA,
      organizationId: WELL_KNOWN.organizationA,
    });
    expect(report.ok && report.value.results[0]?.status).toBe('scheduled');
    const id = report.ok ? report.value.results[0]?.notificationId : null;
    const stored = await module.fakes.store.findById(id ?? asId<'NotificationId'>(''));
    expect(stored.ok && stored.value?.scheduledFor?.toISOString()).toBe('2026-04-01T10:00:00.000Z');
    expect(module.fakes.push.sent).toHaveLength(0);
  });

  it('honours an explicit schedule and applies quiet hours on top of it', async () => {
    await module.fakes.preferences.upsert([
      {
        ...defaultPreference(userA, 'draws'),
        quietHours: { start: '22:00', end: '07:00' },
        timezone: 'Asia/Kolkata',
      },
    ]);
    const report = await module.service.notify({
      templateKey: 'draw.reminder',
      params: {
        drawId: ORDER,
        organizationName: 'Chai Point',
        scheduledAt: '2026-04-02T18:00:00.000Z',
      },
      userId: userA,
      scheduledFor: new Date('2026-04-02T17:00:00.000Z'), // 22:30 IST: inside quiet hours
    });
    const id = report.ok ? report.value.results[0]?.notificationId : null;
    const stored = await module.fakes.store.findById(id ?? asId<'NotificationId'>(''));
    expect(stored.ok && stored.value?.scheduledFor?.toISOString()).toBe('2026-04-03T01:30:00.000Z');
    const past = await module.service.notify({
      templateKey: 'draw.reminder',
      params: {
        drawId: ORDER,
        organizationName: 'Chai Point',
        scheduledAt: '2026-04-02T18:00:00.000Z',
      },
      userId: userB,
      scheduledFor: new Date('2026-03-01T00:00:00.000Z'),
    });
    expect(past.ok && past.value.results[0]?.status).toBe('dispatched');
  });

  it('deduplicates by key within the window and again after it', async () => {
    const request = {
      templateKey: 'order.status_changed' as const,
      params: orderParams,
      userId: userA,
      dedupeKey: `order:${ORDER}:shipped`,
    };
    const first = await module.service.notify(request);
    const second = await module.service.notify(request);
    expect(second.ok && second.value.results[0]?.status).toBe('deduplicated');
    expect(second.ok && second.value.results[0]?.notificationId).toBe(
      first.ok ? first.value.results[0]?.notificationId : null,
    );
    expect(module.fakes.push.sent).toHaveLength(1);
    harness.clock.advance(25 * 60 * 60 * 1000);
    const third = await module.service.notify(request);
    expect(third.ok && third.value.results[0]?.status).toBe('dispatched');
    expect(module.fakes.push.sent).toHaveLength(2);
    const custom = await module.service.notify({ ...request, dedupeWindowMs: 1000 });
    expect(custom.ok && custom.value.results[0]?.status).toBe('deduplicated');
    harness.clock.advance(2000);
    const afterCustom = await module.service.notify({ ...request, dedupeWindowMs: 1000 });
    expect(afterCustom.ok && afterCustom.value.results[0]?.status).toBe('dispatched');
  });

  it('skips a disabled category and respects the push toggle', async () => {
    await module.fakes.preferences.upsert([
      { ...defaultPreference(userA, 'orders'), inApp: false, push: false, email: false },
      { ...defaultPreference(userB, 'orders'), push: false },
    ]);
    const report = await module.service.notify({
      templateKey: 'order.status_changed',
      params: orderParams,
      userIds: [userA, userB],
    });
    expect(report.ok && report.value.results).toEqual([
      { userId: userA, status: 'category_disabled', notificationId: null, channels: [] },
      expect.objectContaining({ userId: userB, status: 'dispatched', channels: ['in_app'] }),
    ]);
    expect(module.fakes.push.sent).toHaveLength(0);
    expect(await module.fakes.store.unreadCount(userA, harness.clock.now())).toEqual({
      ok: true,
      value: 0,
    });
  });

  it('returns an empty report when nobody is addressed and errors on bad input', async () => {
    const nobody = await module.service.notify({
      templateKey: 'order.status_changed',
      params: orderParams,
      userIds: [],
    });
    expect(nobody).toEqual({
      ok: true,
      value: { templateKey: 'order.status_changed', results: [] },
    });
    const badParams = await module.service.notify({
      templateKey: 'order.status_changed',
      params: { ...orderParams, orderId: 'not-a-uuid' },
      userId: userA,
    });
    expect(!badParams.ok && badParams.error.code).toBe(
      NotificationErrors.InvalidTemplateParams.code,
    );
  });

  it('retires a device the provider no longer knows', async () => {
    await registerToken(userA, TOKEN_A2);
    module.fakes.push.failToken(TOKEN_A, 'DeviceNotRegistered');
    const report = await module.service.notify({
      templateKey: 'order.status_changed',
      params: orderParams,
      userId: userA,
    });
    const id = report.ok ? report.value.results[0]?.notificationId : null;
    const deliveries = await module.fakes.store.findByNotification(
      id ?? asId<'NotificationId'>(''),
    );
    expect(
      deliveries.ok &&
        deliveries.value.filter((d) => d.channel === 'push').map((d) => [d.recipient, d.status]),
    ).toEqual([
      [TOKEN_A, 'invalid_token'],
      [TOKEN_A2, 'sent'],
    ]);
    const active = await module.fakes.pushTokens.findActiveByUsers([userA]);
    expect(active.ok && active.value.map((t) => t.token)).toEqual([TOKEN_A2]);
  });

  it('distinguishes permanent rejections from transient failures', async () => {
    await registerToken(userA, TOKEN_A2);
    module.fakes.push.failToken(TOKEN_A, 'MessageTooBig');
    module.fakes.push.failToken(TOKEN_A2, 'MessageRateExceeded');
    const report = await module.service.notify({
      templateKey: 'order.status_changed',
      params: orderParams,
      userId: userA,
    });
    const id = report.ok ? report.value.results[0]?.notificationId : null;
    const deliveries = await module.fakes.store.findByNotification(
      id ?? asId<'NotificationId'>(''),
    );
    expect(
      deliveries.ok &&
        deliveries.value
          .filter((d) => d.channel === 'push')
          .map((d) => [d.status, d.attempts, d.error]),
    ).toEqual([
      ['failed', 1, 'MessageTooBig: MessageTooBig'],
      ['queued', 1, 'MessageRateExceeded: MessageRateExceeded'],
    ]);
    // The rate-limited delivery is now due for the retry job.
    const due = await module.fakes.store.findDue(harness.clock.now(), 10);
    expect(due.ok && due.value.map((n) => n.id)).toEqual([id]);
  });

  it('leaves deliveries queued when the push transport is down', async () => {
    module.fakes.push.failTransportOnce(NotificationErrors.PushSendFailed({ status: 503 }));
    const report = await module.service.notify({
      templateKey: 'order.status_changed',
      params: orderParams,
      userId: userA,
    });
    expect(report.ok).toBe(true);
    const id = report.ok ? report.value.results[0]?.notificationId : null;
    const deliveries = await module.fakes.store.findQueued([id ?? asId<'NotificationId'>('')]);
    expect(deliveries.ok && deliveries.value.map((d) => [d.status, d.attempts])).toEqual([
      ['queued', 1],
    ]);
    expect(harness.logger.records.some((r) => r.message === 'push transport failed')).toBe(true);
  });

  it('records an unconfigured provider as a rejected delivery without failing the notify', async () => {
    const { UnconfiguredEmailSender } =
      await import('../infrastructure/providers/unconfigured-senders');
    const { createNotificationsModule } = await import('../infrastructure/factories');
    const custom = createNotificationsModule({
      notifications: module.fakes.store,
      deliveries: module.fakes.store,
      pushTokens: module.fakes.pushTokens,
      preferences: module.fakes.preferences,
      contacts: module.fakes.contacts,
      organizations: module.fakes.organizations,
      members: module.fakes.members,
      customers: module.fakes.customers,
      followers: module.fakes.followers,
      segments: module.fakes.segments,
      participants: module.fakes.participants,
      push: module.fakes.push,
      email: new UnconfiguredEmailSender(),
      sms: module.fakes.sms,
      whatsapp: module.fakes.whatsapp,
      clock: harness.clock,
      ids,
      logger: harness.logger,
    });
    await module.fakes.preferences.upsert([
      { ...defaultPreference(userA, 'security'), email: true },
    ]);
    const report = await custom.service.notify({
      templateKey: 'login.new_device',
      params: { deviceLabel: null, ipAddress: null, at: START },
      userId: userA,
    });
    const id = report.ok ? report.value.results[0]?.notificationId : null;
    const deliveries = await module.fakes.store.findByNotification(
      id ?? asId<'NotificationId'>(''),
    );
    const email = deliveries.ok ? deliveries.value.find((d) => d.channel === 'email') : undefined;
    expect(email).toMatchObject({ status: 'failed', provider: 'email-unconfigured' });
    expect(email?.error).toContain('not configured');
  });

  it('sends to a bare email for people without an account', async () => {
    const sent = await module.service.notifyContact({
      templateKey: 'member.invited',
      params: {
        organizationId: WELL_KNOWN.organizationA,
        organizationName: 'Chai Point',
        roleName: 'Cashier',
        invitedByName: 'Asha',
        inviteUrl: '/invite/tok',
      },
      email: 'new@example.com',
      phone: '+919876543210',
      locale: 'hi-IN',
    });
    expect(sent.ok && sent.value.sent).toEqual([
      { channel: 'email', providerMessageId: 'mock-email-1' },
    ]);
    expect(module.fakes.email.sent[0]).toMatchObject({
      to: 'new@example.com',
      subject: 'Pravah पर Chai Point से जुड़ें',
    });
    expect(module.fakes.store.notifications.size).toBe(0);
    const bad = await module.service.notifyContact({
      templateKey: 'member.invited',
      params: {
        organizationId: 'x',
        organizationName: '',
        roleName: '',
        invitedByName: null,
        inviteUrl: '',
      },
      email: 'new@example.com',
      phone: null,
    });
    expect(!bad.ok && bad.error.code).toBe(NotificationErrors.InvalidTemplateParams.code);
    module.fakes.email.failNext(NotificationErrors.ProviderNotConfigured({ channel: 'email' }));
    const down = await module.service.notifyContact({
      templateKey: 'member.invited',
      params: {
        organizationId: WELL_KNOWN.organizationA,
        organizationName: 'Chai Point',
        roleName: 'Cashier',
        invitedByName: null,
        inviteUrl: '/invite/tok',
      },
      email: 'new@example.com',
      phone: null,
    });
    expect(!down.ok && down.error.code).toBe(NotificationErrors.ProviderNotConfigured.code);
    await expect(
      module.fakes.contacts.findUserIdByContact({ email: 'A@example.com', phone: null }),
    ).resolves.toEqual({ ok: true, value: userA });
    await expect(
      module.fakes.contacts.findUserIdByContact({ email: null, phone: null }),
    ).resolves.toEqual({ ok: true, value: null });
  });

  it('cancels scheduled reminders by dedupe key', async () => {
    const report = await module.service.notify({
      templateKey: 'voucher.expiring',
      params: {
        voucherId: ORDER,
        organizationName: 'Chai Point',
        value: null,
        expiresAt: '2026-04-10T00:00:00.000Z',
      },
      userId: userA,
      dedupeKey: 'voucher.expiring:v1',
      scheduledFor: new Date('2026-04-08T00:00:00.000Z'),
    });
    expect(report.ok && report.value.results[0]?.status).toBe('scheduled');
    expect(await module.service.cancelScheduled(userA, 'voucher.expiring:v1')).toEqual({
      ok: true,
      value: 1,
    });
    expect(await module.service.cancelScheduled(userA, 'voucher.expiring:v1')).toEqual({
      ok: true,
      value: 0,
    });
  });
});
