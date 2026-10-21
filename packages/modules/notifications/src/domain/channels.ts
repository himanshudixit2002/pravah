/** Delivery channels. The list matches the `NotificationDispatched` event payload. */
export const CHANNELS = ['push', 'in_app', 'email', 'sms', 'whatsapp'] as const;

export type Channel = (typeof CHANNELS)[number];

export function isChannel(value: unknown): value is Channel {
  return typeof value === 'string' && (CHANNELS as readonly string[]).includes(value);
}

/** The in-app inbox has no external provider; its deliveries are complete the moment the row exists. */
export const INBOX_PROVIDER = 'inbox';

/** Permission keys this module introduces (inserted by its migration). */
export const NOTIFICATION_PERMISSIONS = {
  /** Run the worker-side jobs (send pending, digests, receipts). Service role holds `*`. */
  dispatch: 'notification.dispatch',
  /** Existing foundation key: manage organization-level notification settings. */
  manage: 'notification.manage',
} as const;
