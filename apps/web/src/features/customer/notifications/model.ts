import { type NotificationCategory, type PreferenceDto } from '@pravah/notifications';

/**
 * The notification categories a shopper receives. Business categories (stock, plan, team) belong to
 * the dashboard's settings and are left untouched by the account page.
 */
export const CUSTOMER_CATEGORIES = [
  'orders',
  'invoices',
  'vouchers',
  'claims',
  'draws',
  'announcements',
  'security',
] as const satisfies readonly NotificationCategory[];
export type CustomerCategory = (typeof CUSTOMER_CATEGORIES)[number];

export const NOTIFICATION_VIEWS = ['inbox', 'preferences'] as const;
export type NotificationView = (typeof NOTIFICATION_VIEWS)[number];

export function notificationViewFrom(value: unknown): NotificationView {
  return NOTIFICATION_VIEWS.find((view) => view === value) ?? 'inbox';
}

export interface ChannelToggles {
  /** The category's master switch: push and email need it on. */
  readonly inApp: boolean;
  readonly push: boolean;
  readonly email: boolean;
}

export interface PreferenceFormState {
  readonly categories: Readonly<Record<CustomerCategory, ChannelToggles>>;
  readonly quietHours: {
    readonly enabled: boolean;
    readonly start: string;
    readonly end: string;
  };
  readonly timezone: string;
}

/** Push and the inbox on, email off: what the module assumes for a category nobody touched. */
const DEFAULT_TOGGLES: ChannelToggles = { inApp: true, push: true, email: false };
const DEFAULT_QUIET_START = '22:00';
const DEFAULT_QUIET_END = '07:00';

/**
 * One form for every customer category. Quiet hours and their time zone are per category in the
 * module; the account offers one window for all of them, starting from the first category that has
 * quiet hours, in the customer's profile time zone (one zone for the whole account).
 */
export function preferenceFormFrom(
  preferences: readonly PreferenceDto[],
  profileZone: string,
): PreferenceFormState {
  const byCategory = new Map(preferences.map((preference) => [preference.category, preference]));
  const categories = Object.fromEntries(
    CUSTOMER_CATEGORIES.map((category) => {
      const stored = byCategory.get(category);
      const toggles: ChannelToggles = stored
        ? { inApp: stored.inApp, push: stored.push, email: stored.email }
        : DEFAULT_TOGGLES;
      return [category, toggles];
    }),
  ) as Record<CustomerCategory, ChannelToggles>;
  const ours = CUSTOMER_CATEGORIES.flatMap((category) => byCategory.get(category) ?? []);
  const quiet = ours.find((p) => p.quietHoursStart !== null && p.quietHoursEnd !== null);
  return {
    categories,
    quietHours: {
      enabled: quiet !== undefined,
      start: quiet?.quietHoursStart ?? DEFAULT_QUIET_START,
      end: quiet?.quietHoursEnd ?? DEFAULT_QUIET_END,
    },
    timezone: profileZone,
  };
}

/** The module's input: every customer category, push and email forced off with the inbox off. */
export function preferenceUpdateFrom(state: PreferenceFormState): PreferenceDto[] {
  return CUSTOMER_CATEGORIES.map((category) => {
    const toggles = state.categories[category];
    return {
      category,
      inApp: toggles.inApp,
      push: toggles.inApp && toggles.push,
      email: toggles.inApp && toggles.email,
      quietHoursStart: state.quietHours.enabled ? state.quietHours.start : null,
      quietHoursEnd: state.quietHours.enabled ? state.quietHours.end : null,
      timezone: state.timezone,
    };
  });
}
