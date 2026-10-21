import { CommonErrors, asId, err, ok, type Result } from '@pravah/kernel';
import { z } from 'zod';
import { DataExportJob } from '../../domain/data-export-job';
import { DEFAULT_PREFERENCES } from '../../domain/preferences';
import { LOCALES, PLATFORMS, SIGN_IN_METHODS, THEMES } from '../../domain/types';
import { UserProfile } from '../../domain/user-profile';
import { UserSession } from '../../domain/user-session';

/** PostgREST renders timestamptz as ISO 8601 with microseconds and an offset; `Date.parse` handles it. */
const TimestampSchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), 'timestamp')
  .transform((value) => new Date(value));
const NullableTimestampSchema = TimestampSchema.nullable();

const ConsentLogEntrySchema = z.object({
  key: z.enum(['marketing', 'account_deletion']),
  granted: z.boolean(),
  at: z.string(),
  source: z.string(),
});

export const UserProfileRowSchema = z.object({
  id: z.uuid(),
  display_name: z.string(),
  avatar_file_id: z.uuid().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  email_verified_at: NullableTimestampSchema,
  phone_verified_at: NullableTimestampSchema,
  locale: z.enum(LOCALES),
  timezone: z.string(),
  theme: z.enum(THEMES),
  preferences: z.record(z.string(), z.unknown()).nullable(),
  marketing_consent: z.boolean(),
  consent_log: z.array(ConsentLogEntrySchema).nullable(),
  registered_at: NullableTimestampSchema,
  registration_method: z.enum(SIGN_IN_METHODS).nullable(),
  deletion_requested_at: NullableTimestampSchema,
  deleted_at: NullableTimestampSchema,
  version: z.number().int(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type UserProfileRow = z.infer<typeof UserProfileRowSchema>;

export const UserSessionRowSchema = z.object({
  id: z.uuid(),
  user_id: z.uuid(),
  supabase_session_id: z.string(),
  device_label: z.string().nullable(),
  platform: z.enum(PLATFORMS),
  user_agent: z.string().nullable(),
  ip_address: z.string().nullable(),
  last_seen_at: TimestampSchema,
  revoked_at: NullableTimestampSchema,
  created_at: TimestampSchema,
});
export type UserSessionRow = z.infer<typeof UserSessionRowSchema>;

export const DataExportJobRowSchema = z.object({
  id: z.uuid(),
  user_id: z.uuid(),
  status: z.enum(['queued', 'running', 'done', 'failed']),
  file_id: z.uuid().nullable(),
  requested_at: TimestampSchema,
  started_at: NullableTimestampSchema,
  completed_at: NullableTimestampSchema,
  error: z.string().nullable(),
});
export type DataExportJobRow = z.infer<typeof DataExportJobRowSchema>;

/** A row that fails validation is a programming or migration error, surfaced as `Unexpected`. */
export function parseRow<S extends z.ZodType>(
  schema: S,
  raw: unknown,
  table: string,
): Result<z.output<S>> {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.Unexpected({
      table,
      issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    }),
  );
}

export function parseRows<S extends z.ZodType>(
  schema: S,
  raw: unknown,
  table: string,
): Result<z.output<S>[]> {
  if (!Array.isArray(raw))
    return err(CommonErrors.Unexpected({ table, reason: 'expected an array' }));
  const out: z.output<S>[] = [];
  for (const item of raw) {
    const parsed = parseRow(schema, item, table);
    if (!parsed.ok) return parsed;
    out.push(parsed.value);
  }
  return ok(out);
}

export function profileFromRow(row: UserProfileRow): UserProfile {
  const reducedMotion = row.preferences?.reducedMotion;
  return UserProfile.rehydrate({
    id: asId<'UserId'>(row.id),
    displayName: row.display_name,
    avatarFileId: row.avatar_file_id === null ? null : asId(row.avatar_file_id),
    email: row.email,
    phone: row.phone,
    emailVerifiedAt: row.email_verified_at,
    phoneVerifiedAt: row.phone_verified_at,
    preferences: {
      locale: row.locale,
      timezone: row.timezone,
      theme: row.theme,
      reducedMotion:
        typeof reducedMotion === 'boolean' ? reducedMotion : DEFAULT_PREFERENCES.reducedMotion,
    },
    marketingConsent: row.marketing_consent,
    consentLog: row.consent_log ?? [],
    registeredAt: row.registered_at,
    registrationMethod: row.registration_method,
    deletionRequestedAt: row.deletion_requested_at,
    deletedAt: row.deleted_at,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

/** Only the columns a user may edit directly; lifecycle columns go through SQL functions. */
export function profileToEditableColumns(profile: UserProfile): Record<string, unknown> {
  const p = profile.props;
  return {
    display_name: p.displayName,
    avatar_file_id: p.avatarFileId,
    marketing_consent: p.marketingConsent,
    consent_log: p.consentLog,
    ...preferencesToColumns(p.preferences),
  };
}

export function preferencesToColumns(
  preferences: UserProfile['props']['preferences'],
): Record<string, unknown> {
  return {
    locale: preferences.locale,
    timezone: preferences.timezone,
    theme: preferences.theme,
    preferences: { reducedMotion: preferences.reducedMotion },
  };
}

export function sessionFromRow(row: UserSessionRow): UserSession {
  return UserSession.rehydrate({
    id: asId(row.id),
    userId: asId<'UserId'>(row.user_id),
    supabaseSessionId: row.supabase_session_id,
    deviceLabel: row.device_label,
    platform: row.platform,
    userAgent: row.user_agent,
    ipAddress: row.ip_address,
    lastSeenAt: row.last_seen_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
  });
}

export function exportJobFromRow(row: DataExportJobRow): DataExportJob {
  return DataExportJob.rehydrate({
    id: asId(row.id),
    userId: asId<'UserId'>(row.user_id),
    status: row.status,
    fileId: row.file_id === null ? null : asId(row.file_id),
    requestedAt: row.requested_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    error: row.error,
  });
}

export function exportJobToColumns(job: DataExportJob): Record<string, unknown> {
  const j = job.props;
  return {
    status: j.status,
    file_id: j.fileId,
    started_at: j.startedAt?.toISOString() ?? null,
    completed_at: j.completedAt?.toISOString() ?? null,
    error: j.error,
  };
}
