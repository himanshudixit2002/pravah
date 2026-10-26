import { type AuditTrail, type ImpersonationSessions } from '@pravah/audit';
import {
  createActorContext,
  ok,
  type AsyncResult,
  type Clock,
  type IdGenerator,
  type Logger,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type PlatformAdminAction } from '../../domain/admin-action';
import { type BlocklistEntry } from '../../domain/blocklist';
import { type BusinessSummary } from '../../domain/business';
import { type PlatformCategory } from '../../domain/category';
import { type ImpersonationTokenRecord } from '../../domain/impersonation';
import { type JobRun } from '../../domain/job-run';
import { LAUNCH_TAXONOMY } from '../../domain/launch-taxonomy';
import { type ModerationCase } from '../../domain/moderation';
import { type WebhookLog } from '../../domain/operations';
import { type AdminWriteMeta } from '../../domain/ports';
import { type RiskSignal } from '../../domain/risk-signal';
import {
  DEFAULT_GLOBAL_SETTINGS,
  SETTING_DEFINITIONS,
  type StoredSetting,
} from '../../domain/settings';
import { type CronHealth, type QueueHealth } from '../../domain/system-health';
import { type VerificationStatus } from '../../domain/verification';

/** A business as the in-memory store keeps it: the summary plus what the overview counts. */
export interface StoredBusiness extends BusinessSummary {
  readonly branchCount: number;
  readonly closureRequestedAt: Date | null;
}

export interface StoredMember {
  readonly organizationId: OrganizationId;
  readonly userId: UserId;
  status: 'invited' | 'active' | 'suspended';
}

export interface StoredUser {
  readonly id: UserId;
  readonly displayName: string | null;
  readonly email: string | null;
}

/** `verification_requests` (owned by organizations); the queue joins the business on read. */
export interface StoredVerification {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly status: VerificationStatus;
  readonly documentFileIds: readonly string[];
  readonly notes: string | null;
  readonly requestedBy: UserId | null;
  readonly decidedBy: UserId | null;
  readonly decidedAt: Date | null;
  readonly reason: string | null;
  readonly createdAt: Date;
}

/** `outbox_events` (foundation), as far as the console looks at it. */
export interface StoredOutboxEvent {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly organizationId: OrganizationId | null;
  readonly occurredAt: Date;
  attempts: number;
  lastError: string | null;
  dispatchedAt: Date | null;
  readonly createdAt: Date;
}

export interface InMemoryPlatformAdminDatabaseDeps {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly logger: Logger;
  readonly trail: AuditTrail;
  readonly sessions: ImpersonationSessions;
}

export interface AuditedAction {
  readonly meta: AdminWriteMeta;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly organizationId: OrganizationId | null;
  readonly before: unknown;
  readonly after: unknown;
}

/**
 * The tables of this context (and the slices of foundation, organizations and audit tables it
 * reads) held in memory, shared by every in-memory adapter so cross-table effects match the SQL
 * functions: a suspension changes what `isActiveMember` answers, a block shows up in lookups.
 */
export class InMemoryPlatformAdminDatabase {
  readonly businesses = new Map<string, StoredBusiness>();
  readonly members: StoredMember[] = [];
  readonly users = new Map<string, StoredUser>();
  readonly admins = new Map<string, { grantedBy: UserId | null; grantedAt: Date }>();
  readonly verifications = new Map<string, StoredVerification>();
  readonly settings = new Map<string, StoredSetting>();
  readonly categories = new Map<string, PlatformCategory>();
  readonly moderationCases = new Map<string, ModerationCase>();
  readonly riskSignals = new Map<string, RiskSignal>();
  readonly blocklist = new Map<string, BlocklistEntry>();
  readonly tokens = new Map<string, ImpersonationTokenRecord>();
  readonly jobRuns = new Map<string, JobRun>();
  readonly outbox = new Map<string, StoredOutboxEvent>();
  readonly webhookLogs: WebhookLog[] = [];
  readonly adminActions: PlatformAdminAction[] = [];
  /** pgmq and pg_cron are absent in memory unless a test says otherwise. */
  queue: QueueHealth = {
    available: false,
    depth: null,
    oldestMessageAgeSeconds: null,
    totalMessages: null,
  };
  cron: CronHealth = { available: false, failuresLast24h: 0, recentRuns: [] };

  constructor(readonly deps: InMemoryPlatformAdminDatabaseDeps) {
    for (const category of LAUNCH_TAXONOMY) this.categories.set(category.key, category);
    for (const definition of SETTING_DEFINITIONS) {
      this.settings.set(definition.key, {
        key: definition.key,
        value: DEFAULT_GLOBAL_SETTINGS[definition.field],
        isPublic: definition.isPublic,
        version: 1,
        updatedAt: null,
        updatedBy: null,
      });
    }
  }

  get now(): Date {
    return this.deps.clock.now();
  }

  isPlatformAdmin(userId: UserId): boolean {
    return this.admins.has(userId);
  }

  /** Mirrors `app.is_member`: an active seat in an onboarding or active business. */
  isActiveMember(organizationId: OrganizationId, userId: UserId): boolean {
    const business = this.businesses.get(organizationId);
    if (
      business === undefined ||
      (business.status !== 'active' && business.status !== 'onboarding')
    ) {
      return false;
    }
    return this.members.some(
      (m) => m.organizationId === organizationId && m.userId === userId && m.status === 'active',
    );
  }

  /**
   * The audit module's `app.audit_append` as the SQL functions call it: trusted provenance (the
   * admin as actor, the action time, the event id), then the admin action row that links to it.
   */
  async recordAudited(input: AuditedAction): AsyncResult<PlatformAdminAction> {
    const trusted = createActorContext({
      organizationId: input.organizationId,
      actorId: null,
      permissions: '*',
      correlationId: input.meta.correlationId,
      clock: this.deps.clock,
      logger: this.deps.logger,
    });
    const entry = await this.deps.trail.record(
      {
        action: input.action,
        subjectType: input.targetType,
        subjectId: input.targetId,
        before: input.before,
        after: input.after,
        eventId: input.meta.auditEventId,
        actor: { id: input.meta.adminUserId, type: 'user' },
        occurredAt: input.meta.at,
      },
      trusted,
    );
    if (!entry.ok) return entry;
    return ok(this.appendAction(input, entry.value.id));
  }

  /** An admin action row without its own audit entry (the audit came from elsewhere). */
  appendAction(
    input: Omit<AuditedAction, 'before'> & { readonly before?: unknown },
    auditEntryId: string | null,
  ): PlatformAdminAction {
    const row: PlatformAdminAction = {
      id: this.deps.ids.next(),
      adminUserId: input.meta.adminUserId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      organizationId: input.organizationId,
      details: JSON.parse(
        JSON.stringify({ before: input.before ?? null, after: input.after ?? null }),
      ) as Record<string, unknown>,
      correlationId: input.meta.correlationId,
      auditEntryId,
      at: input.meta.at,
    };
    this.adminActions.push(row);
    return row;
  }
}
