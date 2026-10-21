import { err, ok, type Result, type UserId } from '@pravah/kernel';
import { type NotificationCategory, NOTIFICATION_CATEGORIES } from './categories';
import { type Channel } from './channels';
import { NotificationErrors } from './errors';
import { validateQuietHours, validateTimezone, type QuietHours } from './quiet-hours';
import { type TemplateDefinition } from './templates';

/**
 * How one user wants one category delivered. The inbox toggle is the category's master switch: with
 * `inApp` off nothing is written, so push and email cannot be on without it.
 */
export interface NotificationPreference {
  readonly userId: UserId;
  readonly category: NotificationCategory;
  readonly push: boolean;
  readonly inApp: boolean;
  readonly email: boolean;
  readonly quietHours: QuietHours | null;
  /** IANA zone the quiet hours are expressed in; null falls back to the organization's, then IST. */
  readonly timezone: string | null;
}

export type PreferenceMap = ReadonlyMap<NotificationCategory, NotificationPreference>;

export function defaultPreference(
  userId: UserId,
  category: NotificationCategory,
): NotificationPreference {
  return {
    userId,
    category,
    push: true,
    inApp: true,
    email: false,
    quietHours: null,
    timezone: null,
  };
}

export function defaultPreferences(userId: UserId): NotificationPreference[] {
  return NOTIFICATION_CATEGORIES.map((category) => defaultPreference(userId, category));
}

export function preferenceFor(
  preferences: PreferenceMap,
  userId: UserId,
  category: NotificationCategory,
): NotificationPreference {
  return preferences.get(category) ?? defaultPreference(userId, category);
}

export function validatePreference(input: NotificationPreference): Result<NotificationPreference> {
  if (!input.inApp && (input.push || input.email)) {
    return err(NotificationErrors.InvalidPreference({ category: input.category }));
  }
  if (input.quietHours) {
    const quiet = validateQuietHours(input.quietHours);
    if (!quiet.ok) return quiet;
  }
  if (input.timezone !== null) {
    const zone = validateTimezone(input.timezone);
    if (!zone.ok) return zone;
  }
  return ok(input);
}

export function isCategoryDisabled(preference: Pick<NotificationPreference, 'inApp'>): boolean {
  return !preference.inApp;
}

/** Inbox first, then the external channels: the order delivery rows are created in. */
const CHANNEL_ORDER: readonly Channel[] = ['in_app', 'push', 'email', 'sms', 'whatsapp'];

/** Channels the template offers that the user has not switched off. SMS and WhatsApp follow the template. */
export function resolveChannels(
  template: Pick<TemplateDefinition, 'channels'>,
  preference: NotificationPreference,
): Channel[] {
  return [...template.channels]
    .sort((a, b) => CHANNEL_ORDER.indexOf(a) - CHANNEL_ORDER.indexOf(b))
    .filter((channel) => {
      switch (channel) {
        case 'in_app':
          return preference.inApp;
        case 'push':
          return preference.push;
        case 'email':
          return preference.email;
        case 'sms':
        case 'whatsapp':
          return true;
      }
    });
}
