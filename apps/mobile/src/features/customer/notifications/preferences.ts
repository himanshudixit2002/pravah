import { type NotificationCategory, type PreferenceDto } from '@pravah/notifications';

/** Categories a customer receives (business categories stay as they are when saving). */
export const CUSTOMER_CATEGORIES = [
  'orders',
  'claims',
  'vouchers',
  'draws',
  'invoices',
  'announcements',
  'security',
] as const satisfies readonly NotificationCategory[];

export type CustomerCategory = (typeof CUSTOMER_CATEGORIES)[number];

export type PreferenceChannel = 'push' | 'inApp' | 'email';

/** Security alerts cannot be silenced in the app inbox (sign-in from a new device, 2FA changes). */
export function isLocked(category: NotificationCategory, channel: PreferenceChannel): boolean {
  return category === 'security' && channel === 'inApp';
}

export function setChannel(
  preferences: readonly PreferenceDto[],
  category: NotificationCategory,
  channel: PreferenceChannel,
  enabled: boolean,
): PreferenceDto[] {
  return preferences.map((preference) =>
    preference.category === category && !isLocked(category, channel)
      ? { ...preference, [channel]: enabled }
      : preference,
  );
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isTimeOfDay(value: string): boolean {
  return TIME.test(value);
}

export interface QuietHours {
  readonly start: string;
  readonly end: string;
}

/** The quiet hours shared by the customer's categories, or null when none are set. */
export function quietHoursOf(preferences: readonly PreferenceDto[]): QuietHours | null {
  for (const preference of preferences) {
    if (preference.quietHoursStart !== null && preference.quietHoursEnd !== null) {
      return { start: preference.quietHoursStart, end: preference.quietHoursEnd };
    }
  }
  return null;
}

/**
 * One quiet-hours window for every customer category (null clears it), in the device's zone.
 * Pushes in the window wait until it ends; the inbox still receives them.
 */
export function applyQuietHours(
  preferences: readonly PreferenceDto[],
  quiet: QuietHours | null,
  timezone: string | null,
): PreferenceDto[] {
  const customer: readonly NotificationCategory[] = CUSTOMER_CATEGORIES;
  return preferences.map((preference) =>
    customer.includes(preference.category)
      ? {
          ...preference,
          quietHoursStart: quiet?.start ?? null,
          quietHoursEnd: quiet?.end ?? null,
          timezone: quiet === null ? preference.timezone : timezone,
        }
      : preference,
  );
}
