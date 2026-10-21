import { SequentialIdGenerator, createActorContext, type ActorContext } from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { NOTIFICATION_CATEGORIES } from '../../domain/categories';
import {
  createInMemoryNotifications,
  type InMemoryNotifications,
} from '../../infrastructure/factories';

const TOKEN = 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]';
const ORDER = '22222222-2222-4222-8222-222222222222';

describe('user-facing use cases', () => {
  let harness = createTestHarness();
  let module: InMemoryNotifications;
  let asA: ActorContext;
  let asB: ActorContext;
  let anonymous: ActorContext;

  beforeEach(() => {
    harness = createTestHarness({ now: '2026-04-01T09:00:00.000Z' });
    module = createInMemoryNotifications({
      clock: harness.clock,
      ids: new SequentialIdGenerator(),
      logger: harness.logger,
    });
    asA = createActorContext({
      actorId: WELL_KNOWN.ownerA,
      clock: harness.clock,
      logger: harness.logger,
    });
    asB = createActorContext({
      actorId: WELL_KNOWN.ownerB,
      clock: harness.clock,
      logger: harness.logger,
    });
    anonymous = createActorContext({ clock: harness.clock, logger: harness.logger });
  });

  async function seedInbox(count: number) {
    for (let i = 0; i < count; i += 1) {
      harness.clock.advance(1000);
      await module.service.notify({
        templateKey: 'order.status_changed',
        params: {
          orderId: ORDER,
          organizationName: `Shop ${i}`,
          toStatus: 'packed',
          trackingUrl: null,
        },
        userId: WELL_KNOWN.ownerA,
      });
    }
  }

  describe('push tokens', () => {
    it('registers, re-registers and unregisters for the signed-in user', async () => {
      const registered = await module.useCases.registerPushToken.execute(
        { token: `  ${TOKEN}  `, platform: 'android', deviceId: 'pixel', appVersion: '1.2.3' },
        asA,
      );
      expect(registered.ok && registered.value).toMatchObject({
        token: TOKEN,
        platform: 'android',
        deviceId: 'pixel',
        appVersion: '1.2.3',
      });
      const again = await module.useCases.registerPushToken.execute(
        { token: TOKEN, platform: 'android' },
        asB,
      );
      expect(again.ok && again.value.deviceId).toBeNull();
      const forA = await module.fakes.pushTokens.findActiveByUsers([WELL_KNOWN.ownerA]);
      expect(forA.ok && forA.value).toEqual([]);
      expect(await module.useCases.unregisterPushToken.execute({ token: TOKEN }, asA)).toEqual({
        ok: true,
        value: { removed: false },
      });
      expect(await module.useCases.unregisterPushToken.execute({ token: TOKEN }, asB)).toEqual({
        ok: true,
        value: { removed: true },
      });
    });

    it('rejects bad tokens and anonymous callers', async () => {
      const bad = await module.useCases.registerPushToken.execute(
        { token: 'nope', platform: 'ios' },
        asA,
      );
      expect(!bad.ok && bad.error.code).toBe('NOTIFICATION_PUSH_TOKEN_INVALID');
      const anon = await module.useCases.registerPushToken.execute(
        { token: TOKEN, platform: 'ios' },
        anonymous,
      );
      expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
      const anonOut = await module.useCases.unregisterPushToken.execute(
        { token: TOKEN },
        anonymous,
      );
      expect(!anonOut.ok && anonOut.error.code).toBe('UNAUTHENTICATED');
    });
  });

  describe('inbox', () => {
    it('pages, counts and marks read for the signed-in user only', async () => {
      await seedInbox(3);
      const page = await module.queries.listInbox.execute({ limit: 2 }, asA);
      expect(page.ok).toBe(true);
      if (!page.ok) return;
      expect(page.value.items.map((n) => n.title)).toEqual([
        'Order update from Shop 2',
        'Order update from Shop 1',
      ]);
      expect(page.value.items[0]).toMatchObject({
        userId: WELL_KNOWN.ownerA,
        readAt: null,
        batchId: null,
        scheduledFor: null,
      });
      expect(typeof page.value.items[0]?.createdAt).toBe('string');
      const rest = await module.queries.listInbox.execute(
        { limit: 2, cursor: page.value.nextCursor ?? undefined },
        asA,
      );
      expect(rest.ok && rest.value.items.map((n) => n.title)).toEqual(['Order update from Shop 0']);
      expect(rest.ok && rest.value.nextCursor).toBeNull();
      expect(await module.queries.unreadCount.execute({}, asA)).toEqual({
        ok: true,
        value: { count: 3 },
      });
      expect(await module.queries.unreadCount.execute({}, asB)).toEqual({
        ok: true,
        value: { count: 0 },
      });

      const first = page.value.items[0]?.id ?? '';
      expect(await module.useCases.markRead.execute({ ids: [first, first] }, asB)).toEqual({
        ok: true,
        value: { updated: 0 },
      });
      expect(await module.useCases.markRead.execute({ ids: [first, first] }, asA)).toEqual({
        ok: true,
        value: { updated: 1 },
      });
      const unread = await module.queries.listInbox.execute({ unreadOnly: true }, asA);
      expect(unread.ok && unread.value.items).toHaveLength(2);
      expect(await module.useCases.markAllRead.execute({}, asA)).toEqual({
        ok: true,
        value: { updated: 2 },
      });
      expect(await module.queries.unreadCount.execute({}, asA)).toEqual({
        ok: true,
        value: { count: 0 },
      });
      const empty = await module.queries.listInbox.execute({}, asB);
      expect(empty.ok && empty.value).toEqual({ items: [], nextCursor: null });
    });

    it('requires a signed-in actor', async () => {
      for (const result of [
        await module.queries.listInbox.execute({}, anonymous),
        await module.queries.unreadCount.execute({}, anonymous),
        await module.useCases.markRead.execute({ ids: [ORDER] }, anonymous),
        await module.useCases.markAllRead.execute({}, anonymous),
      ]) {
        expect(!result.ok && result.error.code).toBe('UNAUTHENTICATED');
      }
    });
  });

  describe('preferences', () => {
    it('returns defaults for every category and persists updates', async () => {
      const defaults = await module.queries.getPreferences.execute({}, asA);
      expect(defaults.ok && defaults.value.preferences).toHaveLength(
        NOTIFICATION_CATEGORIES.length,
      );
      expect(defaults.ok && defaults.value.preferences[0]).toEqual({
        category: 'orders',
        push: true,
        inApp: true,
        email: false,
        quietHoursStart: null,
        quietHoursEnd: null,
        timezone: null,
      });
      const updated = await module.useCases.updatePreferences.execute(
        {
          preferences: [
            {
              category: 'orders',
              push: false,
              inApp: true,
              email: true,
              quietHoursStart: '22:00',
              quietHoursEnd: '07:00',
              timezone: 'Asia/Kolkata',
            },
            {
              category: 'draws',
              push: false,
              inApp: false,
              email: false,
              quietHoursStart: null,
              quietHoursEnd: null,
              timezone: null,
            },
          ],
        },
        asA,
      );
      expect(updated.ok).toBe(true);
      if (!updated.ok) return;
      expect(updated.value.userId).toBe(WELL_KNOWN.ownerA);
      expect(updated.value.preferences.find((p) => p.category === 'orders')).toEqual({
        category: 'orders',
        push: false,
        inApp: true,
        email: true,
        quietHoursStart: '22:00',
        quietHoursEnd: '07:00',
        timezone: 'Asia/Kolkata',
      });
      expect(updated.value.preferences.find((p) => p.category === 'draws')?.inApp).toBe(false);
      expect(updated.value.preferences.find((p) => p.category === 'claims')?.push).toBe(true);
      const forB = await module.queries.getPreferences.execute({}, asB);
      expect(forB.ok && forB.value.preferences.every((p) => p.push)).toBe(true);
    });

    it('rejects inconsistent toggles, bad quiet hours, bad zones and duplicates', async () => {
      const base = {
        push: true,
        inApp: true,
        email: false,
        quietHoursStart: null,
        quietHoursEnd: null,
        timezone: null,
      };
      const pushOnly = await module.useCases.updatePreferences.execute(
        { preferences: [{ ...base, category: 'orders', inApp: false }] },
        asA,
      );
      expect(!pushOnly.ok && pushOnly.error.code).toBe('NOTIFICATION_PREFERENCE_INVALID');
      const sameTime = await module.useCases.updatePreferences.execute(
        {
          preferences: [
            { ...base, category: 'orders', quietHoursStart: '09:00', quietHoursEnd: '09:00' },
          ],
        },
        asA,
      );
      expect(!sameTime.ok && sameTime.error.code).toBe('NOTIFICATION_QUIET_HOURS_INVALID');
      const zone = await module.useCases.updatePreferences.execute(
        { preferences: [{ ...base, category: 'orders', timezone: 'Mars/Base' }] },
        asA,
      );
      expect(!zone.ok && zone.error.code).toBe('NOTIFICATION_TIMEZONE_INVALID');
      const twice = await module.useCases.updatePreferences.execute(
        {
          preferences: [
            { ...base, category: 'orders' },
            { ...base, category: 'orders' },
          ],
        },
        asA,
      );
      expect(!twice.ok && twice.error.message).toContain('more than once');
      const anon = await module.useCases.updatePreferences.execute(
        { preferences: [{ ...base, category: 'orders' }] },
        anonymous,
      );
      expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
      expect((await module.queries.getPreferences.execute({}, anonymous)).ok).toBe(false);
      const stored = await module.fakes.preferences.findByUser(WELL_KNOWN.ownerA);
      expect(stored.ok && stored.value).toEqual([]);
    });
  });
});
