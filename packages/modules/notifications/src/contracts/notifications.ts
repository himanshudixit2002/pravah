import { IsoDateTimeSchema, UuidSchema } from '@pravah/events';
import { asId } from '@pravah/kernel';
import { z } from 'zod';
import { NOTIFICATION_CATEGORIES } from '../domain/categories';
import { CHANNELS } from '../domain/channels';
import { type Notification } from '../domain/notification';
import { type NotificationPreference } from '../domain/preferences';
import { PUSH_PLATFORMS, type PushToken } from '../domain/push-token';
import { TEMPLATE_KEYS } from '../domain/templates';

export const NotificationCategorySchema = z.enum(NOTIFICATION_CATEGORIES);
export const ChannelSchema = z.enum(CHANNELS);
export const PushPlatformSchema = z.enum(PUSH_PLATFORMS);
export const TemplateKeySchema = z.enum(TEMPLATE_KEYS);
const TimeOfDaySchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM');

export const NotificationDtoSchema = z.object({
  id: UuidSchema,
  userId: UuidSchema,
  organizationId: UuidSchema.nullable(),
  templateKey: TemplateKeySchema,
  templateVersion: z.number().int().positive(),
  category: NotificationCategorySchema,
  title: z.string(),
  body: z.string(),
  deepLink: z.string().nullable(),
  data: z.record(z.string(), z.unknown()),
  readAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  scheduledFor: IsoDateTimeSchema.nullable(),
  batchId: UuidSchema.nullable(),
});
export type NotificationDto = z.infer<typeof NotificationDtoSchema>;

export const InboxPageDtoSchema = z.object({
  items: z.array(NotificationDtoSchema),
  nextCursor: z.string().nullable(),
});
export type InboxPageDto = z.infer<typeof InboxPageDtoSchema>;

export const ListInboxInputSchema = z.object({
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().min(1).optional(),
  unreadOnly: z.boolean().optional(),
});
export type ListInboxInput = z.infer<typeof ListInboxInputSchema>;

export const MarkReadInputSchema = z.object({
  ids: z.array(UuidSchema).min(1).max(200),
});
export type MarkReadInput = z.infer<typeof MarkReadInputSchema>;

export const MarkReadOutputSchema = z.object({ updated: z.number().int().nonnegative() });
export type MarkReadOutput = z.infer<typeof MarkReadOutputSchema>;

export const UnreadCountDtoSchema = z.object({ count: z.number().int().nonnegative() });
export type UnreadCountDto = z.infer<typeof UnreadCountDtoSchema>;

export const RegisterPushTokenInputSchema = z.object({
  token: z.string().trim().min(1).max(512),
  platform: PushPlatformSchema,
  deviceId: z.string().trim().min(1).max(200).nullable().optional(),
  appVersion: z.string().trim().min(1).max(50).nullable().optional(),
});
export type RegisterPushTokenInput = z.infer<typeof RegisterPushTokenInputSchema>;

export const UnregisterPushTokenInputSchema = z.object({
  token: z.string().trim().min(1).max(512),
});
export type UnregisterPushTokenInput = z.infer<typeof UnregisterPushTokenInputSchema>;

export const PushTokenDtoSchema = z.object({
  id: UuidSchema,
  token: z.string(),
  platform: PushPlatformSchema,
  deviceId: z.string().nullable(),
  appVersion: z.string().nullable(),
  lastSeenAt: IsoDateTimeSchema,
  createdAt: IsoDateTimeSchema,
});
export type PushTokenDto = z.infer<typeof PushTokenDtoSchema>;

export const PreferenceDtoSchema = z.object({
  category: NotificationCategorySchema,
  push: z.boolean(),
  inApp: z.boolean(),
  email: z.boolean(),
  quietHoursStart: TimeOfDaySchema.nullable(),
  quietHoursEnd: TimeOfDaySchema.nullable(),
  timezone: z.string().trim().min(1).max(64).nullable(),
});
export type PreferenceDto = z.infer<typeof PreferenceDtoSchema>;

export const PreferencesDtoSchema = z.object({
  userId: UuidSchema,
  preferences: z.array(PreferenceDtoSchema),
});
export type PreferencesDto = z.infer<typeof PreferencesDtoSchema>;

export const UpdatePreferencesInputSchema = z.object({
  preferences: z.array(PreferenceDtoSchema).min(1).max(NOTIFICATION_CATEGORIES.length),
});
export type UpdatePreferencesInput = z.infer<typeof UpdatePreferencesInputSchema>;

// ---------------------------------------------------------------------------------------------------
// Mappers
// ---------------------------------------------------------------------------------------------------

export function toNotificationDto(n: Notification): NotificationDto {
  return {
    id: n.id,
    userId: n.userId,
    organizationId: n.organizationId,
    templateKey: n.templateKey,
    templateVersion: n.templateVersion,
    category: n.category,
    title: n.title,
    body: n.body,
    deepLink: n.deepLink,
    data: { ...n.data },
    readAt: n.readAt?.toISOString() ?? null,
    createdAt: n.createdAt.toISOString(),
    scheduledFor: n.scheduledFor?.toISOString() ?? null,
    batchId: n.batchId,
  };
}

export function toPushTokenDto(t: PushToken): PushTokenDto {
  return {
    id: t.id,
    token: t.token,
    platform: t.platform,
    deviceId: t.deviceId,
    appVersion: t.appVersion,
    lastSeenAt: t.lastSeenAt.toISOString(),
    createdAt: t.createdAt.toISOString(),
  };
}

export function toPreferenceDto(p: NotificationPreference): PreferenceDto {
  return {
    category: p.category,
    push: p.push,
    inApp: p.inApp,
    email: p.email,
    quietHoursStart: p.quietHours?.start ?? null,
    quietHoursEnd: p.quietHours?.end ?? null,
    timezone: p.timezone,
  };
}

/** Shapes a DTO into the domain object; validation (times, zone, toggles) happens in the domain. */
export function fromPreferenceDto(userId: string, dto: PreferenceDto): NotificationPreference {
  const quietHours =
    dto.quietHoursStart !== null && dto.quietHoursEnd !== null
      ? { start: dto.quietHoursStart, end: dto.quietHoursEnd }
      : null;
  return {
    userId: asId<'UserId'>(userId),
    category: dto.category,
    push: dto.push,
    inApp: dto.inApp,
    email: dto.email,
    quietHours,
    timezone: dto.timezone,
  };
}
