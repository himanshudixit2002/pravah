/**
 * @pravah/notifications public API. Other modules import only from this file.
 *
 * One `NotificationService` with push (Expo), in-app inbox and email/SMS/WhatsApp through adapters;
 * a typed, versioned template catalog; per-category preferences with quiet hours; digests; delivery
 * tracking; push token registry; event handlers for the rest of the system.
 */
export const MODULE_NAME = 'notifications' as const;

// Domain
export {
  NOTIFICATION_CATEGORIES,
  isNotificationCategory,
  type NotificationCategory,
} from './domain/categories';
export {
  CHANNELS,
  INBOX_PROVIDER,
  NOTIFICATION_PERMISSIONS,
  isChannel,
  type Channel,
} from './domain/channels';
export { deepLinks } from './domain/deep-links';
export {
  DELIVERY_STATUSES,
  MAX_SEND_ATTEMPTS,
  canTransition,
  isDeliveryStatus,
  recordInvalidToken,
  recordReceipt,
  recordReceiptUnavailable,
  recordRejected,
  recordSendFailure,
  recordSent,
  retryDelivery,
  transition,
  type Delivery,
  type DeliveryEvent,
  type DeliveryStatus,
  type ReceiptOutcome,
} from './domain/delivery';
export { buildDigest, nextDigestSlot } from './domain/digest';
export { NotificationErrors } from './domain/errors';
export type { BatchId, DeliveryId, NotificationId, PushTokenId } from './domain/ids';
export {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  isLocale,
  resolveLocale,
  type Locale,
  type Localized,
} from './domain/locale';
export {
  DEFAULT_DEDUPE_WINDOW_MS,
  createNotification,
  isUnread,
  isVisible,
  markRead,
  visibleAt,
  type NewNotification,
  type Notification,
} from './domain/notification';
export type {
  CustomerUserLookup,
  DeliveryLog,
  DrawParticipantLookup,
  EmailMessage,
  EmailSender,
  EnqueueCommand,
  EnqueueResult,
  FollowerLookup,
  InboxQuery,
  NewDelivery,
  NotificationRepository,
  OrganizationLookup,
  OrganizationMemberLookup,
  OrganizationSummary,
  PreferenceRepository,
  PushSender,
  PushTokenRepository,
  RegisterTokenCommand,
  SegmentAudienceLookup,
  SendReceipt,
  SmsSender,
  TextMessage,
  UserContact,
  UserContactLookup,
  WhatsAppSender,
} from './domain/ports';
export {
  defaultPreference,
  defaultPreferences,
  isCategoryDisabled,
  preferenceFor,
  resolveChannels,
  validatePreference,
  type NotificationPreference,
  type PreferenceMap,
} from './domain/preferences';
export {
  DEFAULT_PUSH_TTL_SECONDS,
  PUSH_ERROR_CODES,
  PUSH_RECEIPT_BATCH_SIZE,
  PUSH_RECEIPT_DELAY_MS,
  PUSH_SEND_BATCH_SIZE,
  isInvalidTokenError,
  isPushErrorCode,
  isTransientPushError,
  type PushErrorCode,
  type PushMessage,
  type PushReceipt,
  type PushTicket,
} from './domain/push';
export {
  EXPO_PUSH_TOKEN_PATTERN,
  MAX_PUSH_TOKEN_LENGTH,
  PUSH_PLATFORMS,
  isActiveToken,
  isPushPlatform,
  validatePushToken,
  type PushPlatform,
  type PushToken,
} from './domain/push-token';
export {
  isWithinQuietHours,
  parseTimeOfDay,
  quietHoursEnd,
  validateQuietHours,
  validateTimezone,
  type QuietHours,
} from './domain/quiet-hours';
export {
  TEMPLATE_KEYS,
  TemplateRegistry,
  defineTemplate,
  isTemplateKey,
  type DigestOptions,
  type ParamsSchema,
  type RenderOptions,
  type RenderedNotification,
  type TemplateDefinition,
  type TemplateKey,
  type TemplateOptions,
  type TemplateParamsOf,
  type TemplatePriority,
} from './domain/templates';
export {
  addLocalDays,
  formatDate,
  formatDateTime,
  formatTime,
  isValidTimezone,
  localDateTime,
  timezoneOffsetMs,
  zonedTimeToUtc,
  type LocalDateTime,
} from './domain/time';

// Contracts
export * from './contracts/notifications';
export * from './contracts/templates';

// Application
export { createSystemContext, requireDispatchAccess } from './application/access';
export {
  DeliveryDispatcher,
  type DeliveryDispatcherDeps,
  type DigestBatch,
  type DispatchItem,
  type DispatchSummary,
} from './application/delivery-dispatcher';
export * from './application/handlers';
export {
  NotificationService,
  type NotificationServiceDeps,
  type NotifyReport,
  type NotifyRequest,
  type NotifyStatus,
  type NotifyUserResult,
} from './application/notification-service';
export {
  planNotification,
  type NotificationPlan,
  type PlanInput,
} from './application/plan-notification';
export { ListInboxQuery, type ListInboxDeps } from './application/use-cases/list-inbox';
export {
  MarkAllReadUseCase,
  MarkReadUseCase,
  type MarkReadDeps,
} from './application/use-cases/mark-read';
export {
  NotifyMemberInvitedUseCase,
  type NotifyMemberInvitedDeps,
  type NotifyMemberInvitedInput,
} from './application/use-cases/notify-member-invited';
export {
  GetPreferencesQuery,
  UpdatePreferencesUseCase,
  type PreferencesDeps,
} from './application/use-cases/preferences';
export {
  ProcessReceiptsUseCase,
  RECEIPT_GIVE_UP_MS,
  type ProcessReceiptsDeps,
  type ReceiptsReport,
} from './application/use-cases/process-receipts';
export {
  RegisterPushTokenUseCase,
  type RegisterPushTokenDeps,
} from './application/use-cases/register-push-token';
export {
  DRAW_REMINDER_DEDUPE_WINDOW_MS,
  DRAW_REMINDER_LEAD_MS,
  ScheduleDrawRemindersUseCase,
  drawReminderDedupeKey,
  type ScheduleDrawRemindersDeps,
  type ScheduleDrawRemindersInput,
} from './application/use-cases/schedule-draw-reminders';
export { SendDigestsUseCase, type SendDigestsDeps } from './application/use-cases/send-digests';
export {
  DEFAULT_JOB_LIMIT,
  SendPendingUseCase,
  type JobInput,
  type JobReport,
  type SendPendingDeps,
} from './application/use-cases/send-pending';
export {
  UnregisterPushTokenUseCase,
  type UnregisterPushTokenDeps,
} from './application/use-cases/unregister-push-token';
export { UnreadCountQuery, type UnreadCountDeps } from './application/use-cases/unread-count';

// Infrastructure
export * from './infrastructure/__contracts__';
export {
  createInMemoryNotifications,
  createNotificationsModule,
  createSupabaseNotifications,
  type InMemoryNotifications,
  type InMemoryNotificationsOptions,
  type NotificationsModule,
  type NotificationsModuleDeps,
  type SupabaseNotificationsOptions,
} from './infrastructure/factories';
export {
  InMemoryCustomerUserLookup,
  InMemoryDrawParticipantLookup,
  InMemoryFollowerLookup,
  InMemoryOrganizationLookup,
  InMemoryOrganizationMemberLookup,
  InMemorySegmentAudienceLookup,
  InMemoryUserContactLookup,
  type InMemoryMember,
} from './infrastructure/in-memory/lookups';
export {
  MockEmailSender,
  MockPushSender,
  MockSmsSender,
  MockWhatsAppSender,
} from './infrastructure/in-memory/mock-senders';
export { InMemoryNotificationStore } from './infrastructure/in-memory/notification-store';
export { InMemoryPreferenceRepository } from './infrastructure/in-memory/preference-repository';
export { InMemoryPushTokenRepository } from './infrastructure/in-memory/push-token-repository';
export {
  EXPO_PUSH_RECEIPTS_URL,
  EXPO_PUSH_SEND_URL,
  ExpoPushSender,
  type ExpoPushSenderOptions,
  type FetchLike,
} from './infrastructure/providers/expo-push-sender';
export {
  UnconfiguredEmailSender,
  UnconfiguredSmsSender,
  UnconfiguredWhatsAppSender,
} from './infrastructure/providers/unconfigured-senders';
export {
  FUNCTIONS as NOTIFICATION_SQL_FUNCTIONS,
  TABLES as NOTIFICATION_TABLES,
  asSupabaseLike,
  type SupabaseLike,
  type SupabaseResponse,
} from './infrastructure/supabase/client';
export { SupabaseDeliveryLog } from './infrastructure/supabase/delivery-log';
export { FakeSupabase, type FakeSupabaseOptions } from './infrastructure/supabase/fake-supabase';
export {
  SupabaseCustomerUserLookup,
  SupabaseOrganizationLookup,
  SupabaseOrganizationMemberLookup,
  SupabaseUserContactLookup,
} from './infrastructure/supabase/lookups';
export { SupabaseNotificationRepository } from './infrastructure/supabase/notification-repository';
export { SupabasePreferenceRepository } from './infrastructure/supabase/preference-repository';
export { SupabasePushTokenRepository } from './infrastructure/supabase/push-token-repository';
export { mapSupabaseError } from './infrastructure/supabase/errors';
