import { type PreferenceDto } from '@pravah/notifications';
import { describe, expect, it } from 'vitest';
import {
  BUSINESS_CATEGORIES,
  PersonalNotificationsSchema,
  toPersonalValues,
  toPreferenceDtos,
} from './personal-notifications';

const stored: PreferenceDto[] = [
  {
    category: 'orders',
    inApp: true,
    push: false,
    email: true,
    quietHoursStart: '21:30',
    quietHoursEnd: '08:00',
    timezone: 'Asia/Kolkata',
  },
  {
    category: 'vouchers',
    inApp: false,
    push: false,
    email: false,
    quietHoursStart: null,
    quietHoursEnd: null,
    timezone: null,
  },
];

describe('personal notification preferences', () => {
  it('reads stored rows and defaults the rest, ignoring customer categories', () => {
    const values = toPersonalValues(stored);
    expect(Object.keys(values.categories)).toEqual([...BUSINESS_CATEGORIES]);
    expect(values.categories.orders).toEqual({ inApp: true, push: false, email: true });
    expect(values.categories.team).toEqual({ inApp: true, push: true, email: false });
    expect(values.quietHours).toEqual({ enabled: true, start: '21:30', end: '08:00' });
  });

  it('switches push and email off with the inbox and applies quiet hours to every category', () => {
    const values = toPersonalValues(stored);
    values.categories.team = { inApp: false, push: true, email: true };
    const dtos = toPreferenceDtos(values, 'Asia/Kolkata');
    expect(dtos).toHaveLength(BUSINESS_CATEGORIES.length);
    expect(dtos.find((dto) => dto.category === 'team')).toMatchObject({
      inApp: false,
      push: false,
      email: false,
      quietHoursStart: '21:30',
      quietHoursEnd: '08:00',
      timezone: 'Asia/Kolkata',
    });
  });

  it('clears quiet hours when they are off', () => {
    const values = toPersonalValues([]);
    expect(values.quietHours.enabled).toBe(false);
    const [first] = toPreferenceDtos(values, 'Asia/Kolkata');
    expect(first).toMatchObject({ quietHoursStart: null, quietHoursEnd: null, timezone: null });
  });

  it('refuses an empty or malformed quiet-hours window', () => {
    const values = toPersonalValues([]);
    const same = PersonalNotificationsSchema.safeParse({
      ...values,
      quietHours: { enabled: true, start: '22:00', end: '22:00' },
    });
    expect(same.success).toBe(false);
    expect(same.error?.issues[0]?.message).toBe('QUIET_HOURS_EMPTY');
    const malformed = PersonalNotificationsSchema.safeParse({
      ...values,
      quietHours: { enabled: true, start: '25:00', end: '07:00' },
    });
    expect(malformed.error?.issues[0]?.path).toEqual(['quietHours', 'start']);
  });
});
