import { asId } from '@pravah/kernel';
import { z } from 'zod';
import { type PlatformAdminAction, type PlatformAdminMember } from '../../domain/admin-action';
import { BLOCKLIST_KINDS, type BlocklistEntry, type BlocklistMatch } from '../../domain/blocklist';
import {
  BUSINESS_STATUSES,
  type BusinessOverview,
  type BusinessSummary,
} from '../../domain/business';
import { type PlatformCategory } from '../../domain/category';
import { type ImpersonationGrant } from '../../domain/impersonation';
import { JOB_RUN_STATUSES, type JobRun } from '../../domain/job-run';
import {
  MODERATION_ACTIONS,
  MODERATION_STATUSES,
  MODERATION_SUBJECT_TYPES,
  REPORT_REASONS,
  type ModerationCase,
} from '../../domain/moderation';
import { type FailedOutboxEvent, type WebhookLog } from '../../domain/operations';
import { RISK_SIGNAL_KINDS, RISK_SIGNAL_STATUSES, type RiskSignal } from '../../domain/risk-signal';
import { type StoredSetting } from '../../domain/settings';
import { type SystemHealthSnapshot } from '../../domain/system-health';
import { VERIFICATION_STATUSES, type VerificationQueueItem } from '../../domain/verification';

/** Row schemas for every RPC result and table read; `to_jsonb` keys are snake_case. */
export const Timestamp = z
  .string()
  .transform((s) => new Date(s))
  .refine((d) => !Number.isNaN(d.getTime()), 'invalid timestamp');
export const NullableTimestamp = Timestamp.nullable();
const Uuid = z.uuid();
const JsonObject = z.record(z.string(), z.unknown());
const Count = z.number().int().nonnegative();

export const BusinessRowSchema = z.object({
  id: Uuid,
  slug: z.string(),
  display_name: z.string(),
  legal_name: z.string(),
  status: z.enum(BUSINESS_STATUSES),
  plan_code: z.string(),
  business_type: z.string(),
  category_keys: z.array(z.string()),
  gstin: z.string().nullable(),
  verified_at: NullableTimestamp,
  owner_user_id: Uuid,
  owner_name: z.string().nullable(),
  owner_email: z.string().nullable(),
  owner_phone: z.string().nullable(),
  member_count: Count,
  created_at: Timestamp,
  updated_at: Timestamp,
});

export function toBusinessSummary(r: z.output<typeof BusinessRowSchema>): BusinessSummary {
  return {
    id: asId<'OrganizationId'>(r.id),
    slug: r.slug,
    displayName: r.display_name,
    legalName: r.legal_name,
    status: r.status,
    planCode: r.plan_code,
    businessType: r.business_type,
    categoryKeys: r.category_keys,
    gstin: r.gstin,
    verifiedAt: r.verified_at,
    ownerUserId: asId<'UserId'>(r.owner_user_id),
    ownerName: r.owner_name,
    ownerEmail: r.owner_email,
    ownerPhone: r.owner_phone,
    memberCount: r.member_count,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export const OverviewRowSchema = BusinessRowSchema.extend({
  branch_count: Count,
  suspended_member_count: Count,
  pending_verification_id: Uuid.nullable(),
  open_moderation_cases: Count,
  open_risk_signals: Count,
  closure_requested_at: NullableTimestamp,
  suspension_reason: z.string().nullable(),
});

export function toBusinessOverview(r: z.output<typeof OverviewRowSchema>): BusinessOverview {
  return {
    business: toBusinessSummary(r),
    branchCount: r.branch_count,
    suspendedMemberCount: r.suspended_member_count,
    pendingVerificationId: r.pending_verification_id,
    openModerationCases: r.open_moderation_cases,
    openRiskSignals: r.open_risk_signals,
    closureRequestedAt: r.closure_requested_at,
    suspensionReason: r.suspension_reason,
  };
}

export const VerificationRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  status: z.enum(VERIFICATION_STATUSES),
  document_file_ids: z.array(Uuid),
  notes: z.string().nullable(),
  requested_by: Uuid.nullable(),
  decided_by: Uuid.nullable(),
  decided_at: NullableTimestamp,
  reason: z.string().nullable(),
  created_at: Timestamp,
  business_name: z.string(),
  business_slug: z.string(),
  business_status: z.enum(BUSINESS_STATUSES),
});

export function toVerificationItem(
  r: z.output<typeof VerificationRowSchema>,
): VerificationQueueItem {
  return {
    id: r.id,
    organizationId: asId<'OrganizationId'>(r.organization_id),
    businessName: r.business_name,
    businessSlug: r.business_slug,
    businessStatus: r.business_status,
    status: r.status,
    documentFileIds: r.document_file_ids,
    notes: r.notes,
    requestedBy: r.requested_by === null ? null : asId<'UserId'>(r.requested_by),
    decidedBy: r.decided_by === null ? null : asId<'UserId'>(r.decided_by),
    decidedAt: r.decided_at,
    reason: r.reason,
    createdAt: r.created_at,
  };
}

export const PlatformAdminRowSchema = z.object({
  user_id: Uuid,
  granted_by: Uuid.nullable(),
  granted_at: Timestamp,
  display_name: z.string().nullable(),
  email: z.string().nullable(),
});

export const RevokedAdminRowSchema = z.object({ user_id: Uuid });

export function toPlatformAdminMember(
  r: z.output<typeof PlatformAdminRowSchema>,
): PlatformAdminMember {
  return {
    userId: asId<'UserId'>(r.user_id),
    grantedBy: r.granted_by === null ? null : asId<'UserId'>(r.granted_by),
    grantedAt: r.granted_at,
    displayName: r.display_name,
    email: r.email,
  };
}

export const SettingRowSchema = z.object({
  key: z.string(),
  value: z.unknown(),
  is_public: z.boolean(),
  version: z.number().int().positive(),
  updated_at: NullableTimestamp,
  updated_by: Uuid.nullable(),
});

export function toStoredSetting(r: z.output<typeof SettingRowSchema>): StoredSetting {
  return {
    key: r.key,
    value: r.value,
    isPublic: r.is_public,
    version: r.version,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by === null ? null : asId<'UserId'>(r.updated_by),
  };
}

/** `platform_public_settings()`: `{ key: value }` of the public settings. */
export const PublicSettingsRowSchema = z.record(z.string(), z.unknown());

export const CategoryRowSchema = z.object({
  key: z.string(),
  parent_key: z.string().nullable(),
  name_en: z.string(),
  name_hi: z.string(),
  icon: z.string().nullable(),
  sort_order: z.number().int().nonnegative(),
  is_active: z.boolean(),
  version: z.number().int().positive(),
});

export function toCategory(r: z.output<typeof CategoryRowSchema>): PlatformCategory {
  return {
    key: r.key,
    parentKey: r.parent_key,
    nameEn: r.name_en,
    nameHi: r.name_hi,
    icon: r.icon,
    sortOrder: r.sort_order,
    isActive: r.is_active,
    version: r.version,
  };
}

export const CaseRowSchema = z.object({
  id: Uuid,
  subject_type: z.enum(MODERATION_SUBJECT_TYPES),
  subject_id: Uuid,
  organization_id: Uuid,
  reporter_user_id: Uuid.nullable(),
  reason: z.enum(REPORT_REASONS),
  details: z.string().nullable(),
  status: z.enum(MODERATION_STATUSES),
  decision: z.enum(MODERATION_ACTIONS).nullable(),
  decision_note: z.string().nullable(),
  decided_by: Uuid.nullable(),
  decided_at: NullableTimestamp,
  created_at: Timestamp,
  open_reports_for_subject: Count,
});

export const DecidedCaseRowSchema = CaseRowSchema.extend({
  closed_reports: z.number().int().positive(),
});

export function toModerationCase(r: z.output<typeof CaseRowSchema>): ModerationCase {
  return {
    id: r.id,
    subjectType: r.subject_type,
    subjectId: r.subject_id,
    organizationId: asId<'OrganizationId'>(r.organization_id),
    reporterUserId: r.reporter_user_id === null ? null : asId<'UserId'>(r.reporter_user_id),
    reason: r.reason,
    details: r.details,
    status: r.status,
    decision: r.decision,
    decisionNote: r.decision_note,
    decidedBy: r.decided_by === null ? null : asId<'UserId'>(r.decided_by),
    decidedAt: r.decided_at,
    createdAt: r.created_at,
    openReportsForSubject: r.open_reports_for_subject,
  };
}

export const RiskSignalRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid.nullable(),
  kind: z.enum(RISK_SIGNAL_KINDS),
  subject_type: z.string(),
  subject_id: z.string(),
  customer_id: Uuid.nullable(),
  score: z.number().int(),
  details: JsonObject,
  source: z.string(),
  dedupe_key: z.string().nullable(),
  status: z.enum(RISK_SIGNAL_STATUSES),
  resolution_note: z.string().nullable(),
  resolved_by: Uuid.nullable(),
  resolved_at: NullableTimestamp,
  created_at: Timestamp,
});

export function toRiskSignal(r: z.output<typeof RiskSignalRowSchema>): RiskSignal {
  return {
    id: r.id,
    organizationId: r.organization_id === null ? null : asId<'OrganizationId'>(r.organization_id),
    kind: r.kind,
    subjectType: r.subject_type,
    subjectId: r.subject_id,
    customerId: r.customer_id === null ? null : asId<'CustomerId'>(r.customer_id),
    score: r.score,
    details: r.details,
    source: r.source,
    dedupeKey: r.dedupe_key,
    status: r.status,
    resolutionNote: r.resolution_note,
    resolvedBy: r.resolved_by === null ? null : asId<'UserId'>(r.resolved_by),
    resolvedAt: r.resolved_at,
    createdAt: r.created_at,
  };
}

export const BlocklistRowSchema = z.object({
  id: Uuid,
  kind: z.enum(BLOCKLIST_KINDS),
  value: z.string(),
  reason: z.string(),
  added_by: Uuid.nullable(),
  expires_at: NullableTimestamp,
  risk_signal_id: Uuid.nullable(),
  created_at: Timestamp,
});

export function toBlocklistEntry(r: z.output<typeof BlocklistRowSchema>): BlocklistEntry {
  return {
    id: r.id,
    kind: r.kind,
    value: r.value,
    reason: r.reason,
    addedBy: r.added_by === null ? null : asId<'UserId'>(r.added_by),
    expiresAt: r.expires_at,
    riskSignalId: r.risk_signal_id,
    createdAt: r.created_at,
  };
}

export function toBlocklistMatch(r: z.output<typeof BlocklistRowSchema>): BlocklistMatch {
  return { entryId: r.id, kind: r.kind, value: r.value, reason: r.reason, expiresAt: r.expires_at };
}

export const ResolutionRowSchema = z.object({
  signal: RiskSignalRowSchema,
  entries: z.array(BlocklistRowSchema),
});

export const GrantRowSchema = z.object({
  token_id: Uuid,
  session_id: Uuid,
  admin_user_id: Uuid,
  target_user_id: Uuid,
  organization_id: Uuid,
  consent_reference: z.string(),
  expires_at: Timestamp,
  ended_at: NullableTimestamp,
});

export const IssuedGrantRowSchema = GrantRowSchema.extend({
  token: z.string().regex(/^[0-9a-f]{64}$/),
});

export function toGrant(r: z.output<typeof GrantRowSchema>): ImpersonationGrant {
  return {
    tokenId: r.token_id,
    sessionId: r.session_id,
    adminUserId: asId<'UserId'>(r.admin_user_id),
    targetUserId: asId<'UserId'>(r.target_user_id),
    organizationId: asId<'OrganizationId'>(r.organization_id),
    consentReference: r.consent_reference,
    expiresAt: r.expires_at,
    endedAt: r.ended_at,
  };
}

export const RecordedActionRowSchema = z.object({ audit_entry_id: Uuid });

export const JobRunRowSchema = z.object({
  id: Uuid,
  name: z.string(),
  status: z.enum(JOB_RUN_STATUSES),
  started_at: Timestamp,
  finished_at: NullableTimestamp,
  error: z.string().nullable(),
  meta: JsonObject,
});

export function toJobRun(r: z.output<typeof JobRunRowSchema>): JobRun {
  return {
    id: r.id,
    name: r.name,
    status: r.status,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    error: r.error,
    meta: r.meta,
  };
}

const OptionalNumber = z.number().nullable();

/** `admin_system_health()`: guarded facts; missing extensions report `available: false`. */
export const HealthRowSchema = z.object({
  generated_at: Timestamp,
  queue: z.object({
    available: z.boolean(),
    depth: OptionalNumber,
    oldest_message_age_seconds: OptionalNumber,
    total_messages: OptionalNumber,
  }),
  outbox: z.object({
    undispatched: Count,
    failed: Count,
    oldest_undispatched_at: NullableTimestamp,
  }),
  cron: z.object({
    available: z.boolean(),
    failures_last_24h: Count,
    recent_runs: z.array(
      z.object({
        job_name: z.string(),
        status: z.string(),
        started_at: NullableTimestamp,
        finished_at: NullableTimestamp,
        message: z.string().nullable(),
      }),
    ),
  }),
  jobs: z.array(
    z.object({
      name: z.string(),
      last_status: z.enum(JOB_RUN_STATUSES),
      last_started_at: Timestamp,
      last_finished_at: NullableTimestamp,
      failures_last_24h: Count,
      running: Count,
    }),
  ),
});

export function toHealthSnapshot(r: z.output<typeof HealthRowSchema>): SystemHealthSnapshot {
  return {
    generatedAt: r.generated_at,
    queue: {
      available: r.queue.available,
      depth: r.queue.depth,
      oldestMessageAgeSeconds: r.queue.oldest_message_age_seconds,
      totalMessages: r.queue.total_messages,
    },
    outbox: {
      undispatched: r.outbox.undispatched,
      failed: r.outbox.failed,
      oldestUndispatchedAt: r.outbox.oldest_undispatched_at,
    },
    cron: {
      available: r.cron.available,
      failuresLast24h: r.cron.failures_last_24h,
      recentRuns: r.cron.recent_runs.map((run) => ({
        jobName: run.job_name,
        status: run.status,
        startedAt: run.started_at,
        finishedAt: run.finished_at,
        message: run.message,
      })),
    },
    jobs: r.jobs.map((j) => ({
      name: j.name,
      lastStatus: j.last_status,
      lastStartedAt: j.last_started_at,
      lastFinishedAt: j.last_finished_at,
      failuresLast24h: j.failures_last_24h,
      running: j.running,
    })),
  };
}

export const FailedEventRowSchema = z.object({
  id: Uuid,
  name: z.string(),
  version: z.number().int().positive(),
  organization_id: Uuid.nullable(),
  occurred_at: Timestamp,
  attempts: Count,
  last_error: z.string(),
  created_at: Timestamp,
});

export function toFailedEvent(r: z.output<typeof FailedEventRowSchema>): FailedOutboxEvent {
  return {
    id: r.id,
    name: r.name,
    version: r.version,
    organizationId: r.organization_id === null ? null : asId<'OrganizationId'>(r.organization_id),
    occurredAt: r.occurred_at,
    attempts: r.attempts,
    lastError: r.last_error,
    createdAt: r.created_at,
  };
}

export const RetriedEventRowSchema = z.object({ event_id: Uuid, requeued: z.boolean() });

/** `payment_events` as the payments module defines it; optional columns default to null. */
export const WebhookRowSchema = z.object({
  id: Uuid,
  provider: z.string(),
  provider_event_id: z.string().nullable().default(null),
  event_type: z.string(),
  signature_valid: z.boolean().nullable().default(null),
  received_at: Timestamp,
  processed_at: NullableTimestamp.default(null),
  processing_error: z.string().nullable().default(null),
  payload: z.unknown().default({}),
});

export function toWebhookLog(r: z.output<typeof WebhookRowSchema>): WebhookLog {
  return {
    id: r.id,
    provider: r.provider,
    providerEventId: r.provider_event_id,
    eventType: r.event_type,
    signatureValid: r.signature_valid,
    receivedAt: r.received_at,
    processedAt: r.processed_at,
    processingError: r.processing_error,
    payload: r.payload,
  };
}

export const AdminActionRowSchema = z.object({
  id: Uuid,
  admin_user_id: Uuid,
  action: z.string(),
  target_type: z.string(),
  target_id: z.string(),
  organization_id: Uuid.nullable(),
  details: JsonObject,
  correlation_id: z.string().nullable(),
  audit_entry_id: Uuid.nullable(),
  at: Timestamp,
});

export function toAdminAction(r: z.output<typeof AdminActionRowSchema>): PlatformAdminAction {
  return {
    id: r.id,
    adminUserId: asId<'UserId'>(r.admin_user_id),
    action: r.action,
    targetType: r.target_type,
    targetId: r.target_id,
    organizationId: r.organization_id === null ? null : asId<'OrganizationId'>(r.organization_id),
    details: r.details,
    correlationId: r.correlation_id,
    auditEntryId: r.audit_entry_id,
    at: r.at,
  };
}
