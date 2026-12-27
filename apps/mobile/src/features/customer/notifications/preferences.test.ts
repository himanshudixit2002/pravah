import { type PreferenceDto } from '@pravah/notifications';
import { applyQuietHours, isLocked, isTimeOfDay, quietHoursOf, setChannel } from './preferences';

function pref(
  category: PreferenceDto['category'],
  overrides: Partial<PreferenceDto> = {},
): PreferenceDto {
  return {
    category,
    push: true,
    inApp: true,
    email: false,
    quietHoursStart: null,
    quietHoursEnd: null,
    timezone: null,
    ...overrides,
  };
}

const prefs = [pref('orders'), pref('security'), pref('inventory'), pref('vouchers')];

describe('notification preferences', () => {
  it('toggles one channel of one category', () => {
    const next = setChannel(prefs, 'orders', 'push', false);
    expect(next.find((item) => item.category === 'orders')?.push).toBe(false);
    expect(next.find((item) => item.category === 'vouchers')?.push).toBe(true);
  });

  it('never silences security alerts in the inbox', () => {
    expect(isLocked('security', 'inApp')).toBe(true);
    expect(isLocked('security', 'push')).toBe(false);
    const next = setChannel(prefs, 'security', 'inApp', false);
    expect(next.find((item) => item.category === 'security')?.inApp).toBe(true);
  });

  it('applies one quiet-hours window to customer categories only and clears it', () => {
    const quiet = applyQuietHours(prefs, { start: '22:00', end: '07:00' }, 'Asia/Kolkata');
    expect(quiet.find((item) => item.category === 'orders')).toMatchObject({
      quietHoursStart: '22:00',
      quietHoursEnd: '07:00',
      timezone: 'Asia/Kolkata',
    });
    expect(quiet.find((item) => item.category === 'inventory')?.quietHoursStart).toBeNull();
    expect(quietHoursOf(quiet)).toEqual({ start: '22:00', end: '07:00' });
    expect(quietHoursOf(applyQuietHours(quiet, null, null))).toBeNull();
  });

  it('accepts 24-hour times only', () => {
    expect(isTimeOfDay('22:00')).toBe(true);
    expect(isTimeOfDay('07:30')).toBe(true);
    expect(isTimeOfDay('24:00')).toBe(false);
    expect(isTimeOfDay('7:30')).toBe(false);
  });
});
