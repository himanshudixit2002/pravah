import { CommonErrors, type UserId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { NEW_DEVICE_WINDOW_DAYS, detectNewDevice, normalizeDeviceLabel } from './new-device';
import { type SessionId } from './types';
import {
  DEVICE_LABEL_MAX_LENGTH,
  SESSION_TRANSITIONS,
  USER_AGENT_MAX_LENGTH,
  UserSession,
  canTransitionSession,
  cleanDeviceLabel,
  transitionSession,
} from './user-session';

const USER = 'aaaaaaaa-0000-4000-8000-000000000001' as UserId;
const NOW = new Date('2026-04-01T09:00:00.000Z');
const DAY = 86_400_000;

function session(input: {
  id?: string;
  supabaseSessionId?: string;
  deviceLabel?: string | null;
  lastSeenAt?: Date;
  revokedAt?: Date | null;
}): UserSession {
  const created = UserSession.create({
    id: (input.id ?? '00000000-0000-4000-8000-0000000000a1') as SessionId,
    userId: USER,
    supabaseSessionId: input.supabaseSessionId ?? 'sess-1',
    deviceLabel: input.deviceLabel === undefined ? 'Chrome on Mac' : input.deviceLabel,
    platform: 'web',
    userAgent: 'Mozilla/5.0',
    ipAddress: '203.0.113.9',
    now: input.lastSeenAt ?? NOW,
  });
  return input.revokedAt === undefined
    ? created
    : UserSession.rehydrate({ ...created.props, revokedAt: input.revokedAt });
}

describe('cleanDeviceLabel', () => {
  it('normalises whitespace, drops empties and truncates', () => {
    expect(cleanDeviceLabel('  Chrome   on  Mac ')).toBe('Chrome on Mac');
    expect(cleanDeviceLabel('   ')).toBeNull();
    expect(cleanDeviceLabel(null)).toBeNull();
    expect(cleanDeviceLabel('x'.repeat(500))).toHaveLength(DEVICE_LABEL_MAX_LENGTH);
  });
});

describe('UserSession', () => {
  it('creates an active session with cleaned fields', () => {
    const s = UserSession.create({
      id: '00000000-0000-4000-8000-0000000000a1' as SessionId,
      userId: USER,
      supabaseSessionId: 'sess-1',
      deviceLabel: '  Pixel 8 ',
      platform: 'android',
      userAgent: 'u'.repeat(1000),
      ipAddress: null,
      now: NOW,
    });
    expect(s.status).toBe('active');
    expect(s.isActive).toBe(true);
    expect(s.props.deviceLabel).toBe('Pixel 8');
    expect(s.props.userAgent).toHaveLength(USER_AGENT_MAX_LENGTH);
    expect(s.props.lastSeenAt).toEqual(NOW);
    expect(s.props.createdAt).toEqual(NOW);
  });

  it('touch refreshes last seen and keeps old details when the new ones are missing', () => {
    const later = new Date(NOW.getTime() + DAY);
    const touched = session({}).touch({ now: later, ipAddress: null, userAgent: null });
    expect(touched.props.lastSeenAt).toEqual(later);
    expect(touched.props.ipAddress).toBe('203.0.113.9');
    expect(touched.props.userAgent).toBe('Mozilla/5.0');
    const changed = session({}).touch({ now: later, ipAddress: '198.51.100.1', userAgent: 'UA2' });
    expect(changed.props.ipAddress).toBe('198.51.100.1');
    expect(changed.props.userAgent).toBe('UA2');
  });

  it('does not touch a revoked session', () => {
    const revoked = session({ revokedAt: NOW });
    const later = new Date(NOW.getTime() + DAY);
    expect(revoked.touch({ now: later, ipAddress: null, userAgent: null })).toBe(revoked);
  });

  it('revokes once', () => {
    const revoked = session({}).revoke(NOW);
    expect(revoked.ok && revoked.value.status).toBe('revoked');
    expect(revoked.ok && revoked.value.props.revokedAt).toEqual(NOW);
    const again = revoked.ok ? revoked.value.revoke(NOW) : revoked;
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe(CommonErrors.InvalidStateTransition.code);
  });

  it('has an explicit transition table', () => {
    expect(SESSION_TRANSITIONS).toEqual({ active: { revoke: 'revoked' }, revoked: {} });
    expect(canTransitionSession('active', 'revoke')).toBe(true);
    expect(canTransitionSession('revoked', 'revoke')).toBe(false);
    expect(transitionSession('active', 'revoke')).toEqual({ ok: true, value: 'revoked' });
  });
});

describe('detectNewDevice', () => {
  const check = (supabaseSessionId: string, deviceLabel: string | null, now = NOW) => ({
    supabaseSessionId,
    deviceLabel,
    now,
  });

  it('is new on the first login of an account', () => {
    expect(detectNewDevice([], check('sess-1', 'Chrome on Mac'))).toBe(true);
  });

  it('is never new for a session that is already recorded', () => {
    expect(detectNewDevice([session({})], check('sess-1', 'Totally different'))).toBe(false);
  });

  it('is familiar when the same label was seen inside the window, case-insensitively', () => {
    const existing = [session({ supabaseSessionId: 'old' })];
    expect(detectNewDevice(existing, check('sess-2', 'chrome ON mac'))).toBe(false);
    expect(detectNewDevice(existing, check('sess-2', 'Safari on iPhone'))).toBe(true);
  });

  it('is new again once the label has not been seen for the window', () => {
    const stale = [
      session({ supabaseSessionId: 'old', lastSeenAt: new Date(NOW.getTime() - 31 * DAY) }),
    ];
    expect(detectNewDevice(stale, check('sess-2', 'Chrome on Mac'))).toBe(true);
    const edge = [
      session({
        supabaseSessionId: 'old',
        lastSeenAt: new Date(NOW.getTime() - NEW_DEVICE_WINDOW_DAYS * DAY),
      }),
    ];
    expect(detectNewDevice(edge, check('sess-2', 'Chrome on Mac'))).toBe(false);
  });

  it('counts revoked sessions as seen devices', () => {
    const revoked = [session({ supabaseSessionId: 'old', revokedAt: NOW })];
    expect(detectNewDevice(revoked, check('sess-2', 'Chrome on Mac'))).toBe(false);
  });

  it('treats a missing label as its own device identity', () => {
    const unlabeled = [session({ supabaseSessionId: 'old', deviceLabel: null })];
    expect(detectNewDevice(unlabeled, check('sess-2', null))).toBe(false);
    expect(detectNewDevice(unlabeled, check('sess-2', 'Named'))).toBe(true);
  });

  it('property: a label seen within the window is never new, regardless of case or spacing', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 40 }).filter((s) => s.trim().length > 0),
        fc.integer({ min: 0, max: NEW_DEVICE_WINDOW_DAYS * 24 * 60 }),
        fc.boolean(),
        (label, minutesAgo, upper) => {
          const seen = session({
            supabaseSessionId: 'old',
            deviceLabel: label,
            lastSeenAt: new Date(NOW.getTime() - minutesAgo * 60_000),
          });
          const variant = upper ? label.toUpperCase() : `  ${label.toLowerCase()}  `;
          return detectNewDevice([seen], check('sess-2', variant)) === false;
        },
      ),
    );
  });

  it('property: normalisation is idempotent and case-insensitive', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (label) => {
        const once = normalizeDeviceLabel(label);
        return normalizeDeviceLabel(once) === once && once === once.toLowerCase();
      }),
    );
  });
});
