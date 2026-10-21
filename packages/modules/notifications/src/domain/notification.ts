import { type OrganizationId, type UserId } from '@pravah/kernel';
import { type NotificationCategory } from './categories';
import { type BatchId, type NotificationId } from './ids';
import { type TemplateKey } from './templates';

/**
 * One inbox entry. It is also the anchor every delivery (push, email, ...) hangs off, so a notification
 * exists for every channel fan-out even when the user never opens the inbox.
 */
export interface Notification {
  readonly id: NotificationId;
  readonly userId: UserId;
  readonly organizationId: OrganizationId | null;
  readonly templateKey: TemplateKey;
  readonly templateVersion: number;
  readonly category: NotificationCategory;
  readonly title: string;
  readonly body: string;
  readonly deepLink: string | null;
  readonly data: Readonly<Record<string, unknown>>;
  readonly readAt: Date | null;
  readonly createdAt: Date;
  /** Pending until this instant (quiet hours, digest window, reminder). `null` means immediate. */
  readonly scheduledFor: Date | null;
  readonly dedupeKey: string | null;
  readonly batchId: BatchId | null;
}

/** Everything the repository needs to create a row; read state and batch are set later. */
export type NewNotification = Omit<Notification, 'readAt' | 'batchId'>;

/** Two notifications with the same dedupe key for one user within this window collapse into one. */
export const DEFAULT_DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** The moment a notification appears in the inbox: deferred rows surface when they become due. */
export function visibleAt(notification: Pick<Notification, 'createdAt' | 'scheduledFor'>): Date {
  return notification.scheduledFor ?? notification.createdAt;
}

export function isVisible(
  notification: Pick<Notification, 'createdAt' | 'scheduledFor'>,
  now: Date,
): boolean {
  return visibleAt(notification).getTime() <= now.getTime();
}

export function isUnread(notification: Pick<Notification, 'readAt'>): boolean {
  return notification.readAt === null;
}

/** Idempotent: an already-read notification keeps its original `readAt`. */
export function markRead(notification: Notification, at: Date): Notification {
  return notification.readAt ? notification : { ...notification, readAt: at };
}

export function createNotification(input: NewNotification): Notification {
  return { ...input, readAt: null, batchId: null };
}
