import { IsoDateTimeSchema, UuidSchema } from '@pravah/events';
import {
  CommonErrors,
  asId,
  err,
  ok,
  type CustomerId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { z } from 'zod';
import { NOTIFICATION_CATEGORIES } from '../../domain/categories';
import { CHANNELS } from '../../domain/channels';
import { DELIVERY_STATUSES, type Delivery } from '../../domain/delivery';
import { resolveLocale } from '../../domain/locale';
import { type Notification } from '../../domain/notification';
import { type OrganizationSummary, type UserContact } from '../../domain/ports';
import { type NotificationPreference } from '../../domain/preferences';
import { PUSH_PLATFORMS, type PushToken } from '../../domain/push-token';
import { TEMPLATE_KEYS } from '../../domain/templates';

/** Postgres `time` comes back as `HH:MM:SS`; preferences keep `HH:MM`. */
const TimeColumn = z
  .string()
  .regex(/^\d{2}:\d{2}(:\d{2})?$/)
  .transform((t) => t.slice(0, 5));

export const NotificationRowSchema = z.object({
  id: UuidSchema,
  user_id: UuidSchema,
  organization_id: UuidSchema.nullable(),
  template_key: z.enum(TEMPLATE_KEYS),
  template_version: z.number().int().positive(),
  category: z.enum(NOTIFICATION_CATEGORIES),
  title: z.string(),
  body: z.string(),
  deep_link: z.string().nullable(),
  data: z.record(z.string(), z.unknown()),
  read_at: IsoDateTimeSchema.nullable(),
  created_at: IsoDateTimeSchema,
  scheduled_for: IsoDateTimeSchema.nullable(),
  dedupe_key: z.string().nullable(),
  batch_id: UuidSchema.nullable(),
});
export type NotificationRow = z.infer<typeof NotificationRowSchema>;

export const DeliveryRowSchema = z.object({
  id: UuidSchema,
  notification_id: UuidSchema,
  channel: z.enum(CHANNELS),
  provider: z.string(),
  recipient: z.string().nullable(),
  provider_message_id: z.string().nullable(),
  status: z.enum(DELIVERY_STATUSES),
  error: z.string().nullable(),
  attempts: z.number().int().nonnegative(),
  sent_at: IsoDateTimeSchema.nullable(),
  receipt_checked_at: IsoDateTimeSchema.nullable(),
  created_at: IsoDateTimeSchema,
});
export type DeliveryRow = z.infer<typeof DeliveryRowSchema>;

export const PushTokenRowSchema = z.object({
  id: UuidSchema,
  user_id: UuidSchema,
  token: z.string(),
  platform: z.enum(PUSH_PLATFORMS),
  device_id: z.string().nullable(),
  app_version: z.string().nullable(),
  last_seen_at: IsoDateTimeSchema,
  invalidated_at: IsoDateTimeSchema.nullable(),
  created_at: IsoDateTimeSchema,
});

export const PreferenceRowSchema = z.object({
  user_id: UuidSchema,
  category: z.enum(NOTIFICATION_CATEGORIES),
  push: z.boolean(),
  in_app: z.boolean(),
  email: z.boolean(),
  quiet_hours_start: TimeColumn.nullable(),
  quiet_hours_end: TimeColumn.nullable(),
  timezone: z.string().nullable(),
});

export const EnqueueResultSchema = z.object({
  notification: NotificationRowSchema,
  deliveries: z.array(DeliveryRowSchema),
  deduplicated: z.boolean(),
});

export const UserContactRowSchema = z.object({
  user_id: UuidSchema,
  email: z.string().nullable(),
  phone: z.string().nullable(),
  locale: z.string().nullable(),
  timezone: z.string().nullable(),
});

export const CustomerUserRowSchema = z.object({
  customer_id: UuidSchema,
  user_id: UuidSchema,
});

export const OrganizationSummaryRowSchema = z.object({
  id: UuidSchema,
  display_name: z.string(),
  timezone: z.string(),
});

export function toNotification(row: NotificationRow): Notification {
  return {
    id: asId<'NotificationId'>(row.id),
    userId: asId<'UserId'>(row.user_id),
    organizationId: row.organization_id ? asId<'OrganizationId'>(row.organization_id) : null,
    templateKey: row.template_key,
    templateVersion: row.template_version,
    category: row.category,
    title: row.title,
    body: row.body,
    deepLink: row.deep_link,
    data: row.data,
    readAt: row.read_at ? new Date(row.read_at) : null,
    createdAt: new Date(row.created_at),
    scheduledFor: row.scheduled_for ? new Date(row.scheduled_for) : null,
    dedupeKey: row.dedupe_key,
    batchId: row.batch_id ? asId<'BatchId'>(row.batch_id) : null,
  };
}

export function toDelivery(row: DeliveryRow): Delivery {
  return {
    id: asId<'DeliveryId'>(row.id),
    notificationId: asId<'NotificationId'>(row.notification_id),
    channel: row.channel,
    provider: row.provider,
    recipient: row.recipient,
    providerMessageId: row.provider_message_id,
    status: row.status,
    error: row.error,
    attempts: row.attempts,
    sentAt: row.sent_at ? new Date(row.sent_at) : null,
    receiptCheckedAt: row.receipt_checked_at ? new Date(row.receipt_checked_at) : null,
    createdAt: new Date(row.created_at),
  };
}

export function toDeliveryRow(delivery: Delivery): Record<string, unknown> {
  return {
    id: delivery.id,
    notification_id: delivery.notificationId,
    channel: delivery.channel,
    provider: delivery.provider,
    recipient: delivery.recipient,
    provider_message_id: delivery.providerMessageId,
    status: delivery.status,
    error: delivery.error,
    attempts: delivery.attempts,
    sent_at: delivery.sentAt?.toISOString() ?? null,
    receipt_checked_at: delivery.receiptCheckedAt?.toISOString() ?? null,
    created_at: delivery.createdAt.toISOString(),
  };
}

export function toPushToken(row: z.infer<typeof PushTokenRowSchema>): PushToken {
  return {
    id: asId<'PushTokenId'>(row.id),
    userId: asId<'UserId'>(row.user_id),
    token: row.token,
    platform: row.platform,
    deviceId: row.device_id,
    appVersion: row.app_version,
    lastSeenAt: new Date(row.last_seen_at),
    invalidatedAt: row.invalidated_at ? new Date(row.invalidated_at) : null,
    createdAt: new Date(row.created_at),
  };
}

export function toPreference(row: z.infer<typeof PreferenceRowSchema>): NotificationPreference {
  return {
    userId: asId<'UserId'>(row.user_id),
    category: row.category,
    push: row.push,
    inApp: row.in_app,
    email: row.email,
    quietHours:
      row.quiet_hours_start && row.quiet_hours_end
        ? { start: row.quiet_hours_start, end: row.quiet_hours_end }
        : null,
    timezone: row.timezone,
  };
}

export function toPreferenceRow(p: NotificationPreference): Record<string, unknown> {
  return {
    user_id: p.userId,
    category: p.category,
    push: p.push,
    in_app: p.inApp,
    email: p.email,
    quiet_hours_start: p.quietHours?.start ?? null,
    quiet_hours_end: p.quietHours?.end ?? null,
    timezone: p.timezone,
  };
}

export function toUserContact(row: z.infer<typeof UserContactRowSchema>): UserContact {
  return {
    userId: asId<'UserId'>(row.user_id),
    email: row.email,
    phone: row.phone,
    locale: resolveLocale(row.locale),
    timezone: row.timezone,
  };
}

export function toCustomerLink(row: z.infer<typeof CustomerUserRowSchema>): [CustomerId, UserId] {
  return [asId<'CustomerId'>(row.customer_id), asId<'UserId'>(row.user_id)];
}

export function toOrganizationSummary(
  row: z.infer<typeof OrganizationSummaryRowSchema>,
): OrganizationSummary {
  return {
    id: asId<'OrganizationId'>(row.id),
    name: row.display_name,
    timezone: row.timezone,
  };
}

/** Validates untrusted `data` against a row schema; a mismatch is a programming or migration error. */
export function parseRows<T>(schema: z.ZodType<T>, data: unknown): Result<T[]> {
  const parsed = z.array(schema).safeParse(data ?? []);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.Unexpected({
      reason: 'row validation failed',
      issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    }),
  );
}

export function parseRow<T>(schema: z.ZodType<T>, data: unknown): Result<T> {
  const parsed = schema.safeParse(data);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.Unexpected({
      reason: 'row validation failed',
      issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    }),
  );
}
