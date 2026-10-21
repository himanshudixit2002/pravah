import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { NOTIFICATION_CATEGORIES, isNotificationCategory } from './categories';
import { isChannel } from './channels';
import { buildDigest, nextDigestSlot } from './digest';
import { isLocale, pickLocalized, resolveLocale } from './locale';
import { createNotification, isUnread, isVisible, markRead, visibleAt } from './notification';
import {
  defaultPreference,
  defaultPreferences,
  isCategoryDisabled,
  preferenceFor,
  resolveChannels,
  validatePreference,
} from './preferences';
import { isActiveToken, isPushPlatform, validatePushToken } from './push-token';
import { isInvalidTokenError, isPushErrorCode, isTransientPushError } from './push';

const user = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001');
const now = new Date('2026-04-01T09:00:00.000Z');

describe('preferences', () => {
  it('defaults to push + inbox on, email off, no quiet hours', () => {
    expect(defaultPreference(user, 'orders')).toEqual({
      userId: user,
      category: 'orders',
      push: true,
      inApp: true,
      email: false,
      quietHours: null,
      timezone: null,
    });
    expect(defaultPreferences(user)).toHaveLength(NOTIFICATION_CATEGORIES.length);
    expect(preferenceFor(new Map(), user, 'draws').category).toBe('draws');
    const stored = { ...defaultPreference(user, 'draws'), push: false };
    expect(preferenceFor(new Map([['draws', stored]]), user, 'draws')).toBe(stored);
  });

  it('validates toggles, quiet hours and time zone', () => {
    const base = defaultPreference(user, 'orders');
    expect(validatePreference(base).ok).toBe(true);
    const pushWithoutInbox = validatePreference({ ...base, inApp: false, push: true });
    expect(!pushWithoutInbox.ok && pushWithoutInbox.error.code).toBe(
      'NOTIFICATION_PREFERENCE_INVALID',
    );
    expect(validatePreference({ ...base, inApp: false, push: false, email: false }).ok).toBe(true);
    expect(validatePreference({ ...base, quietHours: { start: '22:00', end: '07:00' } }).ok).toBe(
      true,
    );
    expect(validatePreference({ ...base, quietHours: { start: '22:00', end: '25:00' } }).ok).toBe(
      false,
    );
    expect(validatePreference({ ...base, timezone: 'Asia/Kolkata' }).ok).toBe(true);
    expect(validatePreference({ ...base, timezone: 'Nowhere/Land' }).ok).toBe(false);
  });

  it('resolves channels from the template and the toggles', () => {
    const base = defaultPreference(user, 'orders');
    const template = { channels: ['push', 'in_app', 'email', 'sms', 'whatsapp'] as const };
    expect(resolveChannels(template, base)).toEqual(['in_app', 'push', 'sms', 'whatsapp']);
    expect(resolveChannels(template, { ...base, push: false, email: true })).toEqual([
      'in_app',
      'email',
      'sms',
      'whatsapp',
    ]);
    expect(resolveChannels({ channels: ['in_app'] }, { ...base, inApp: false })).toEqual([]);
    expect(isCategoryDisabled({ inApp: false })).toBe(true);
    expect(isCategoryDisabled({ inApp: true })).toBe(false);
  });
});

describe('small domain helpers', () => {
  it('categories, channels, locales', () => {
    expect(isNotificationCategory('orders')).toBe(true);
    expect(isNotificationCategory('spam')).toBe(false);
    expect(isChannel('push')).toBe(true);
    expect(isChannel('fax')).toBe(false);
    expect(isLocale('hi-IN')).toBe(true);
    expect(isLocale('fr-FR')).toBe(false);
    expect(resolveLocale(null)).toBe('en-IN');
    expect(resolveLocale('hi')).toBe('hi-IN');
    expect(resolveLocale('hi-IN')).toBe('hi-IN');
    expect(resolveLocale('en-GB')).toBe('en-IN');
    expect(pickLocalized({ 'en-IN': 'a', 'hi-IN': 'b' }, 'hi-IN')).toBe('b');
  });

  it('push tokens', () => {
    expect(validatePushToken('  ExponentPushToken[abc-DEF_123]  ', 'android')).toEqual({
      ok: true,
      value: 'ExponentPushToken[abc-DEF_123]',
    });
    expect(validatePushToken('ExpoPushToken[abc]', 'ios').ok).toBe(true);
    expect(validatePushToken('fcm-token', 'android').ok).toBe(false);
    expect(validatePushToken('web-subscription-json', 'web').ok).toBe(true);
    expect(validatePushToken('', 'web').ok).toBe(false);
    expect(validatePushToken('x'.repeat(513), 'web').ok).toBe(false);
    expect(isPushPlatform('ios')).toBe(true);
    expect(isPushPlatform('windows')).toBe(false);
    expect(isActiveToken({ invalidatedAt: null })).toBe(true);
    expect(isActiveToken({ invalidatedAt: now })).toBe(false);
  });

  it('push error codes', () => {
    expect(isPushErrorCode('DeviceNotRegistered')).toBe(true);
    expect(isPushErrorCode('Nope')).toBe(false);
    expect(isInvalidTokenError('DeviceNotRegistered')).toBe(true);
    expect(isInvalidTokenError('InvalidToken')).toBe(true);
    expect(isInvalidTokenError('MessageTooBig')).toBe(false);
    expect(isTransientPushError('MessageRateExceeded')).toBe(true);
    expect(isTransientPushError('Unknown')).toBe(true);
    expect(isTransientPushError('InvalidCredentials')).toBe(false);
  });

  it('notification visibility and read state', () => {
    const n = createNotification({
      id: asId<'NotificationId'>('00000000-0000-4000-8000-000000000001'),
      userId: user,
      organizationId: null,
      templateKey: 'order.status_changed',
      templateVersion: 1,
      category: 'orders',
      title: 't',
      body: 'b',
      deepLink: null,
      data: {},
      createdAt: now,
      scheduledFor: null,
      dedupeKey: null,
    });
    expect(n.readAt).toBeNull();
    expect(n.batchId).toBeNull();
    expect(visibleAt(n)).toEqual(now);
    expect(isVisible(n, now)).toBe(true);
    const later = new Date(now.getTime() + 1000);
    const deferred = { ...n, scheduledFor: later };
    expect(visibleAt(deferred)).toEqual(later);
    expect(isVisible(deferred, now)).toBe(false);
    expect(isUnread(n)).toBe(true);
    const read = markRead(n, later);
    expect(read.readAt).toEqual(later);
    expect(markRead(read, new Date(0)).readAt).toEqual(later);
  });

  it('digest slots and summaries', () => {
    expect(nextDigestSlot(new Date('2026-04-01T09:17:00.000Z'), 60).toISOString()).toBe(
      '2026-04-01T10:00:00.000Z',
    );
    expect(nextDigestSlot(new Date('2026-04-01T09:00:00.000Z'), 60).toISOString()).toBe(
      '2026-04-01T10:00:00.000Z',
    );
    expect(nextDigestSlot(new Date('2026-04-01T09:17:00.000Z'), 15).toISOString()).toBe(
      '2026-04-01T09:30:00.000Z',
    );
    expect(nextDigestSlot(new Date('2026-04-01T09:17:00.000Z'), 0).toISOString()).toBe(
      '2026-04-01T09:18:00.000Z',
    );
    expect(buildDigest([{ title: 'A' }], 'en-IN')).toEqual({ title: '1 new update', body: 'A' });
    expect(buildDigest([{ title: 'A' }, { title: 'B' }], 'en-IN')).toEqual({
      title: '2 new updates',
      body: 'A · B',
    });
    expect(
      buildDigest(
        [{ title: 'A' }, { title: 'B' }, { title: 'C' }, { title: 'D' }, { title: 'E' }],
        'en-IN',
      ),
    ).toEqual({
      title: '5 new updates',
      body: 'A · B · C and 2 more',
    });
    expect(buildDigest([{ title: 'A' }], 'hi-IN')).toEqual({ title: '1 नया अपडेट', body: 'A' });
    expect(
      buildDigest([{ title: 'A' }, { title: 'B' }, { title: 'C' }, { title: 'D' }], 'hi-IN'),
    ).toEqual({
      title: '4 नए अपडेट',
      body: 'A · B · C और 1 और',
    });
  });
});
