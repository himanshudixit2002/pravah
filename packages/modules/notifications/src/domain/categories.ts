/**
 * Preference categories. A user tunes channels and quiet hours per category, never per template, so
 * adding a template never changes the settings screen.
 */
export const NOTIFICATION_CATEGORIES = [
  'orders',
  'claims',
  'vouchers',
  'draws',
  'inventory',
  'invoices',
  'plan',
  'team',
  'security',
  'announcements',
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export function isNotificationCategory(value: unknown): value is NotificationCategory {
  return (
    typeof value === 'string' && (NOTIFICATION_CATEGORIES as readonly string[]).includes(value)
  );
}
