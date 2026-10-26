import { z } from 'zod';
import {
  JOB_ERROR_MAX,
  JOB_NAME_PATTERN,
  JOB_RUN_OUTCOMES,
  JOB_RUN_STATUSES,
} from '../domain/job-run';
import { WEBHOOK_STATES } from '../domain/operations';
import { HEALTH_CHECK_KEYS, HEALTH_LEVELS } from '../domain/system-health';
import { ACTION_PATTERN } from '../domain/validation';
import {
  IsoDateTimeSchema,
  JsonObjectSchema,
  PageInputShape,
  UuidSchema,
  pageDtoSchema,
} from './common';

// ---------------------------------------------------------------------------------------------
// System health
// ---------------------------------------------------------------------------------------------

export const HealthLevelSchema = z.enum(HEALTH_LEVELS);

export const SystemHealthDtoSchema = z.object({
  overall: HealthLevelSchema,
  generatedAt: IsoDateTimeSchema,
  checks: z.array(
    z.object({
      key: z.enum(HEALTH_CHECK_KEYS),
      level: HealthLevelSchema,
      value: z.number().nullable(),
      subjects: z.array(z.string()),
    }),
  ),
  queue: z.object({
    available: z.boolean(),
    depth: z.number().int().nullable(),
    oldestMessageAgeSeconds: z.number().int().nullable(),
    totalMessages: z.number().int().nullable(),
  }),
  outbox: z.object({
    undispatched: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    oldestUndispatchedAt: IsoDateTimeSchema.nullable(),
  }),
  cron: z.object({
    available: z.boolean(),
    failuresLast24h: z.number().int().nonnegative(),
    recentRuns: z.array(
      z.object({
        jobName: z.string(),
        status: z.string(),
        startedAt: IsoDateTimeSchema.nullable(),
        finishedAt: IsoDateTimeSchema.nullable(),
        message: z.string().nullable(),
      }),
    ),
  }),
  jobs: z.array(
    z.object({
      name: z.string(),
      lastStatus: z.enum(JOB_RUN_STATUSES),
      lastStartedAt: IsoDateTimeSchema,
      lastFinishedAt: IsoDateTimeSchema.nullable(),
      failuresLast24h: z.number().int().nonnegative(),
      running: z.number().int().nonnegative(),
    }),
  ),
});
export type SystemHealthDto = z.infer<typeof SystemHealthDtoSchema>;

// ---------------------------------------------------------------------------------------------
// Job runs
// ---------------------------------------------------------------------------------------------

const JobNameSchema = z.string().regex(JOB_NAME_PATTERN);
const JobErrorSchema = z
  .string()
  .max(JOB_ERROR_MAX * 2)
  .nullable()
  .optional();

/**
 * Every scheduled job reports through this: `start` then `finish` with the same id, or one
 * `complete` call afterwards. Ids are client-chosen so a retried call is a no-op.
 */
export const RecordJobRunInputSchema = z.discriminatedUnion('phase', [
  z.object({
    phase: z.literal('start'),
    id: UuidSchema.optional(),
    name: JobNameSchema,
    meta: JsonObjectSchema.optional(),
  }),
  z.object({
    phase: z.literal('finish'),
    id: UuidSchema,
    name: JobNameSchema,
    outcome: z.enum(JOB_RUN_OUTCOMES),
    error: JobErrorSchema,
    meta: JsonObjectSchema.optional(),
  }),
  z.object({
    phase: z.literal('complete'),
    id: UuidSchema.optional(),
    name: JobNameSchema,
    outcome: z.enum(JOB_RUN_OUTCOMES),
    startedAt: IsoDateTimeSchema,
    error: JobErrorSchema,
    meta: JsonObjectSchema.optional(),
  }),
]);
export type RecordJobRunInput = z.input<typeof RecordJobRunInputSchema>;

export const JobRunDtoSchema = z.object({
  id: UuidSchema,
  name: z.string(),
  status: z.enum(JOB_RUN_STATUSES),
  startedAt: IsoDateTimeSchema,
  finishedAt: IsoDateTimeSchema.nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  error: z.string().nullable(),
  meta: JsonObjectSchema,
});
export type JobRunDto = z.infer<typeof JobRunDtoSchema>;

export const JobRunPageDtoSchema = pageDtoSchema(JobRunDtoSchema);
export type JobRunPageDto = z.infer<typeof JobRunPageDtoSchema>;

export const ListJobRunsInputSchema = z.object({
  name: JobNameSchema.optional(),
  status: z.enum(JOB_RUN_STATUSES).optional(),
  ...PageInputShape,
});
export type ListJobRunsInput = z.input<typeof ListJobRunsInputSchema>;

// ---------------------------------------------------------------------------------------------
// Webhook logs and failed outbox events
// ---------------------------------------------------------------------------------------------

export const WebhookLogDtoSchema = z.object({
  id: UuidSchema,
  provider: z.string(),
  providerEventId: z.string().nullable(),
  eventType: z.string(),
  signatureValid: z.boolean().nullable(),
  receivedAt: IsoDateTimeSchema,
  processedAt: IsoDateTimeSchema.nullable(),
  processingError: z.string().nullable(),
  state: z.enum(WEBHOOK_STATES),
  payload: z.unknown(),
});
export type WebhookLogDto = z.infer<typeof WebhookLogDtoSchema>;

export const WebhookLogPageDtoSchema = pageDtoSchema(WebhookLogDtoSchema);
export type WebhookLogPageDto = z.infer<typeof WebhookLogPageDtoSchema>;

export const ListWebhookLogsInputSchema = z.object({
  provider: z.string().trim().min(1).max(40).optional(),
  eventType: z.string().trim().min(1).max(100).optional(),
  state: z.enum(WEBHOOK_STATES).optional(),
  ...PageInputShape,
});
export type ListWebhookLogsInput = z.input<typeof ListWebhookLogsInputSchema>;

export const FailedEventDtoSchema = z.object({
  id: UuidSchema,
  name: z.string(),
  version: z.number().int().positive(),
  organizationId: UuidSchema.nullable(),
  occurredAt: IsoDateTimeSchema,
  attempts: z.number().int().nonnegative(),
  lastError: z.string(),
  createdAt: IsoDateTimeSchema,
});
export type FailedEventDto = z.infer<typeof FailedEventDtoSchema>;

export const FailedEventPageDtoSchema = pageDtoSchema(FailedEventDtoSchema);
export type FailedEventPageDto = z.infer<typeof FailedEventPageDtoSchema>;

export const ListFailedEventsInputSchema = z.object({ ...PageInputShape });
export type ListFailedEventsInput = z.input<typeof ListFailedEventsInputSchema>;

export const RetryFailedEventInputSchema = z.object({ eventId: UuidSchema });
export type RetryFailedEventInput = z.input<typeof RetryFailedEventInputSchema>;

export const RetriedEventDtoSchema = z.object({ eventId: UuidSchema, requeued: z.boolean() });
export type RetriedEventDto = z.infer<typeof RetriedEventDtoSchema>;

// ---------------------------------------------------------------------------------------------
// Admin action log
// ---------------------------------------------------------------------------------------------

export const AdminActionDtoSchema = z.object({
  id: UuidSchema,
  adminUserId: UuidSchema,
  action: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  organizationId: UuidSchema.nullable(),
  details: JsonObjectSchema,
  correlationId: z.string().nullable(),
  auditEntryId: UuidSchema.nullable(),
  at: IsoDateTimeSchema,
});
export type AdminActionDto = z.infer<typeof AdminActionDtoSchema>;

export const AdminActionPageDtoSchema = pageDtoSchema(AdminActionDtoSchema);
export type AdminActionPageDto = z.infer<typeof AdminActionPageDtoSchema>;

export const ListAdminActionsInputSchema = z.object({
  adminUserId: UuidSchema.optional(),
  organizationId: UuidSchema.optional(),
  actionPrefix: z
    .string()
    .regex(/^[a-z][a-z0-9_.]{0,99}$/)
    .optional(),
  ...PageInputShape,
});
export type ListAdminActionsInput = z.input<typeof ListAdminActionsInputSchema>;

/** Validates action names the log accepts from other use cases. */
export const AdminActionNameSchema = z.string().regex(ACTION_PATTERN);
