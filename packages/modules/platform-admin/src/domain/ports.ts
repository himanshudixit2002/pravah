import {
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import {
  type AdminActionFilter,
  type NewAdminAction,
  type PlatformAdminAction,
  type PlatformAdminMember,
} from './admin-action';
import {
  type BlocklistCandidate,
  type BlocklistEntry,
  type BlocklistFilter,
  type BlocklistMatch,
  type NewBlocklistEntry,
} from './blocklist';
import {
  type BusinessFilter,
  type BusinessOverview,
  type BusinessSummary,
  type StatusChange,
} from './business';
import { type PlatformCategory } from './category';
import {
  type ImpersonatedAction,
  type ImpersonationGrant,
  type IssuedImpersonation,
  type StartImpersonationCommand,
} from './impersonation';
import { type JobRun, type JobRunCommand, type JobRunFilter } from './job-run';
import {
  type ModerationCase,
  type ModerationDecision,
  type ModerationFilter,
  type NewReport,
} from './moderation';
import { type FailedOutboxEvent, type WebhookLog, type WebhookLogFilter } from './operations';
import { type NewRiskSignal, type RiskSignal, type RiskSignalFilter } from './risk-signal';
import { type SettingChange, type StoredSetting } from './settings';
import { type SystemHealthSnapshot } from './system-health';
import { type VerificationQueueFilter, type VerificationQueueItem } from './verification';

/**
 * Who made an audited change and how to link it. Every admin write records a
 * `platform_admin_actions` row and an audit entry in the same transaction as the change; for the
 * sensitive events of ADR-0122 the entry carries the event id so the `audit.on<Event>` handler's
 * later call collapses into it (ADR-0128). Supabase: the SQL function appends its own event and
 * uses that id, so `auditEventId` is only read by the in-memory adapters.
 */
export interface AdminWriteMeta {
  readonly adminUserId: UserId;
  readonly correlationId: string;
  readonly at: Date;
  readonly auditEventId: string | null;
}

// ---------------------------------------------------------------------------------------------
// Businesses, plans, verification
// ---------------------------------------------------------------------------------------------

export interface BusinessDirectory {
  search(filter: BusinessFilter, page: PageRequest): AsyncResult<Page<BusinessSummary>>;
  findById(id: OrganizationId): AsyncResult<BusinessSummary | null>;
  overview(id: OrganizationId): AsyncResult<BusinessOverview | null>;
  /** Atomic status change with its event, audit entry and admin action (`admin_suspend_org` / `admin_reactivate_org`). */
  changeStatus(change: StatusChange, meta: AdminWriteMeta): AsyncResult<BusinessSummary>;
}

/** The subscription facts the business detail shows (mapped from billing-plans' DTOs). */
export interface BusinessPlan {
  readonly planCode: string;
  readonly status: string;
  readonly billingCycle: string;
  readonly currentPeriodEnd: Date;
  readonly trialEndsAt: Date | null;
  readonly overrideReason: string | null;
}

export interface UsageMeter {
  readonly key: string;
  readonly limit: number | null;
  readonly used: number;
  readonly remaining: number | null;
}

export interface PlanOverrideCommand {
  readonly organizationId: OrganizationId;
  readonly planCode: string;
  readonly reason: string;
  readonly billingCycle: 'month' | 'year' | null;
}

/** billing-plans through its public API (`BillingPlansGateway`), or a map in tests. */
export interface BillingGateway {
  planOf(organizationId: OrganizationId, ctx: ActorContext): AsyncResult<BusinessPlan | null>;
  usageOf(organizationId: OrganizationId, ctx: ActorContext): AsyncResult<readonly UsageMeter[]>;
  overridePlan(command: PlanOverrideCommand, ctx: ActorContext): AsyncResult<BusinessPlan>;
}

export interface VerificationQueueRepository {
  list(
    filter: VerificationQueueFilter,
    page: PageRequest,
  ): AsyncResult<Page<VerificationQueueItem>>;
  findById(id: string): AsyncResult<VerificationQueueItem | null>;
  /** Writes the decision with its events, audit entry and admin action (`admin_decide_verification`). */
  decide(decided: VerificationQueueItem, meta: AdminWriteMeta): AsyncResult<VerificationQueueItem>;
}

export interface SignedDocument {
  readonly fileId: string;
  readonly url: string;
  readonly expiresAt: Date | null;
}

/** Short-lived URLs for the documents of a verification request (files' `GetFileUrlUseCase`). */
export interface DocumentUrlSigner {
  sign(fileId: string, ctx: ActorContext): AsyncResult<SignedDocument>;
}

// ---------------------------------------------------------------------------------------------
// Platform admins, settings, taxonomy
// ---------------------------------------------------------------------------------------------

export interface PlatformAdminRepository {
  list(): AsyncResult<readonly PlatformAdminMember[]>;
  /** Refuses unknown users and existing admins. */
  grant(userId: UserId, reason: string, meta: AdminWriteMeta): AsyncResult<PlatformAdminMember>;
  /** Refuses non-admins, the caller themself and the last remaining admin. */
  revoke(userId: UserId, reason: string, meta: AdminWriteMeta): AsyncResult<void>;
}

export interface PlatformSettingsRepository {
  /** Every stored setting (platform admins). */
  list(): AsyncResult<readonly StoredSetting[]>;
  /** Public settings only, readable by anyone (`platform_public_settings()`). */
  listPublic(): AsyncResult<readonly StoredSetting[]>;
  /** Applies validated changes under per-key optimistic concurrency, one audit entry per key. */
  update(
    changes: readonly SettingChange[],
    meta: AdminWriteMeta,
  ): AsyncResult<readonly StoredSetting[]>;
}

export interface CategoryRepository {
  list(options: { readonly includeInactive: boolean }): AsyncResult<readonly PlatformCategory[]>;
  /** Creates (`expectedVersion` null) or updates under optimistic concurrency. */
  upsert(
    category: PlatformCategory,
    expectedVersion: number | null,
    meta: AdminWriteMeta,
  ): AsyncResult<PlatformCategory>;
  reorder(
    parentKey: string | null,
    orderedKeys: readonly string[],
    meta: AdminWriteMeta,
  ): AsyncResult<readonly PlatformCategory[]>;
}

// ---------------------------------------------------------------------------------------------
// Moderation
// ---------------------------------------------------------------------------------------------

export interface ModerationDecisionResult {
  readonly decided: ModerationCase;
  /** How many open reports about the same subject the decision closed (this one included). */
  readonly closedReports: number;
}

export interface ModerationCaseRepository {
  /**
   * Files a report atomically with the reporter's rate limit (`report_rate_limit_per_hour`) and the
   * one-open-report-per-subject rule (`admin_report_content`).
   */
  fileReport(report: NewReport): AsyncResult<ModerationCase>;
  findById(id: string): AsyncResult<ModerationCase | null>;
  list(filter: ModerationFilter, page: PageRequest): AsyncResult<Page<ModerationCase>>;
  listByReporter(reporterUserId: UserId, page: PageRequest): AsyncResult<Page<ModerationCase>>;
  /** Decides every open report of the subject, plus `ReviewModerated` for reviews (`admin_decide_moderation`). */
  decide(
    decided: ModerationCase,
    decision: ModerationDecision,
    meta: AdminWriteMeta,
  ): AsyncResult<ModerationDecisionResult>;
}

// ---------------------------------------------------------------------------------------------
// Fraud and risk
// ---------------------------------------------------------------------------------------------

/**
 * Where rewards, engagement and sign-in flows send suspicious activity for platform triage.
 * Idempotent per `(source, dedupeKey)`. Supabase: `admin_record_risk_signal` with a service-role
 * client (signals are internal; end users never write them).
 */
export interface RiskSignalSink {
  record(signal: NewRiskSignal): AsyncResult<RiskSignal>;
}

export interface RiskResolutionResult {
  readonly signal: RiskSignal;
  readonly entries: readonly BlocklistEntry[];
}

export interface RiskSignalRepository {
  list(filter: RiskSignalFilter, page: PageRequest): AsyncResult<Page<RiskSignal>>;
  findById(id: string): AsyncResult<RiskSignal | null>;
  /** Closes the signal, adds the blocklist entries (upserting expiry) and audits, atomically. */
  resolve(
    resolved: RiskSignal,
    blocks: readonly NewBlocklistEntry[],
    meta: AdminWriteMeta,
  ): AsyncResult<RiskResolutionResult>;
  /** `CustomerMerged`: repoints the losers' signals to the survivor; returns how many moved. */
  repointCustomers(
    organizationId: OrganizationId,
    survivor: CustomerId,
    merged: readonly CustomerId[],
  ): AsyncResult<number>;
}

/**
 * Anti-fraud lookups (rewards claims, engagement referrals). Candidates are normalised the same
 * way entries are (`normalizeBlocklistValue`); invalid candidates never match. Only active
 * (unexpired) entries match. Supabase: `admin_blocklist_match` with a service-role client.
 */
export interface BlocklistLookup {
  match(candidates: readonly BlocklistCandidate[]): AsyncResult<readonly BlocklistMatch[]>;
}

export interface BlocklistRepository {
  list(filter: BlocklistFilter, page: PageRequest): AsyncResult<Page<BlocklistEntry>>;
  findById(id: string): AsyncResult<BlocklistEntry | null>;
  /** Refuses a duplicate `(kind, value)` with `ADMIN_BLOCKLIST_ENTRY_EXISTS`. */
  add(entry: NewBlocklistEntry, meta: AdminWriteMeta): AsyncResult<BlocklistEntry>;
  remove(id: string, reason: string, meta: AdminWriteMeta): AsyncResult<BlocklistEntry>;
}

// ---------------------------------------------------------------------------------------------
// Impersonation
// ---------------------------------------------------------------------------------------------

export type ImpersonationRef = { readonly sessionId: string } | { readonly token: string };

/**
 * "View as" tokens on top of the audit module's impersonation sessions. `start` opens the audit
 * session (30 minutes) and returns the raw token once; storage keeps only its SHA-256. `validate`
 * is what the web app's `buildActorContext` calls on every request (service role, or the admin who
 * started the session); `recordAction` audits each action taken while viewing.
 */
export interface ImpersonationTokens {
  start(command: StartImpersonationCommand, ctx: ActorContext): AsyncResult<IssuedImpersonation>;
  validate(token: string, ctx: ActorContext): AsyncResult<ImpersonationGrant>;
  end(ref: ImpersonationRef, ctx: ActorContext): AsyncResult<ImpersonationGrant>;
  recordAction(
    token: string,
    action: ImpersonatedAction,
    ctx: ActorContext,
  ): AsyncResult<{ readonly auditEntryId: string }>;
}

/** SHA-256 as lowercase hex, through Web Crypto (the in-memory token store hashes like SQL does). */
export interface TokenHasher {
  sha256Hex(input: string): Promise<string>;
}

// ---------------------------------------------------------------------------------------------
// Operations: jobs, health, outbox, webhooks, admin action log
// ---------------------------------------------------------------------------------------------

export interface JobRunRepository {
  /** Service role only; idempotent per run id (`admin_record_job`). */
  record(command: JobRunCommand): AsyncResult<JobRun>;
  list(filter: JobRunFilter, page: PageRequest): AsyncResult<Page<JobRun>>;
}

/** Guarded reads of queue depth, outbox backlog, cron runs and job runs (`admin_system_health()`). */
export interface SystemHealthProbe {
  snapshot(): AsyncResult<SystemHealthSnapshot>;
}

export interface RetriedEvent {
  readonly eventId: string;
  /** True when the event went back onto the pgmq queue; false when the poller will pick it up. */
  readonly requeued: boolean;
}

export interface OutboxMonitor {
  listFailed(page: PageRequest): AsyncResult<Page<FailedOutboxEvent>>;
  retry(eventId: string, meta: AdminWriteMeta): AsyncResult<RetriedEvent>;
}

export interface WebhookLogReader {
  list(filter: WebhookLogFilter, page: PageRequest): AsyncResult<Page<WebhookLog>>;
}

export interface AdminActionLog {
  /** For admin changes made through another module's API (plan overrides); no audit entry of its own. */
  record(action: NewAdminAction, meta: AdminWriteMeta): AsyncResult<PlatformAdminAction>;
  list(filter: AdminActionFilter, page: PageRequest): AsyncResult<Page<PlatformAdminAction>>;
}
