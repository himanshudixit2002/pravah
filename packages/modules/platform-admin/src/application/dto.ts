import { type Page } from '@pravah/kernel';
import { type PlatformAdminAction, type PlatformAdminMember } from '../domain/admin-action';
import {
  isBlocklistEntryActive,
  type BlocklistEntry,
  type BlocklistMatch,
} from '../domain/blocklist';
import { type BusinessSummary } from '../domain/business';
import { type CategoryNode, type PlatformCategory } from '../domain/category';
import { type ImpersonationGrant } from '../domain/impersonation';
import { jobRunDurationMs, type JobRun } from '../domain/job-run';
import { type ModerationCase } from '../domain/moderation';
import { webhookState, type FailedOutboxEvent, type WebhookLog } from '../domain/operations';
import { type BusinessPlan, type UsageMeter } from '../domain/ports';
import { type RiskSignal } from '../domain/risk-signal';
import { type SystemHealthReport } from '../domain/system-health';
import { type VerificationQueueItem } from '../domain/verification';
import { type BlocklistEntryDto, type BlocklistMatchDto } from '../contracts/blocklist';
import {
  type BusinessPlanDto,
  type BusinessSummaryDto,
  type UsageMeterDto,
} from '../contracts/businesses';
import { type CategoryDto, type CategoryNodeDto } from '../contracts/categories';
import { type ImpersonationGrantDto } from '../contracts/impersonation';
import { type ModerationCaseDto } from '../contracts/moderation';
import {
  type AdminActionDto,
  type FailedEventDto,
  type JobRunDto,
  type SystemHealthDto,
  type WebhookLogDto,
} from '../contracts/operations';
import { type PlatformAdminDto } from '../contracts/platform-admins';
import { type RiskSignalDto } from '../contracts/risk';
import { type VerificationRequestDto } from '../contracts/verification';

const iso = (d: Date): string => d.toISOString();
const isoOrNull = (d: Date | null): string | null => (d === null ? null : d.toISOString());

export function mapPage<T, U>(
  page: Page<T>,
  map: (item: T) => U,
): { items: U[]; nextCursor: string | null } {
  return { items: page.items.map(map), nextCursor: page.nextCursor };
}

export function toBusinessSummaryDto(b: BusinessSummary): BusinessSummaryDto {
  return {
    id: b.id,
    slug: b.slug,
    displayName: b.displayName,
    legalName: b.legalName,
    status: b.status,
    planCode: b.planCode,
    businessType: b.businessType,
    categoryKeys: [...b.categoryKeys],
    gstin: b.gstin,
    verifiedAt: isoOrNull(b.verifiedAt),
    ownerUserId: b.ownerUserId,
    ownerName: b.ownerName,
    ownerEmail: b.ownerEmail,
    ownerPhone: b.ownerPhone,
    memberCount: b.memberCount,
    createdAt: iso(b.createdAt),
    updatedAt: iso(b.updatedAt),
  };
}

export function toBusinessPlanDto(p: BusinessPlan): BusinessPlanDto {
  return {
    planCode: p.planCode,
    status: p.status,
    billingCycle: p.billingCycle,
    currentPeriodEnd: iso(p.currentPeriodEnd),
    trialEndsAt: isoOrNull(p.trialEndsAt),
    overrideReason: p.overrideReason,
  };
}

export function toUsageMeterDto(m: UsageMeter): UsageMeterDto {
  return { key: m.key, limit: m.limit, used: m.used, remaining: m.remaining };
}

export function toVerificationDto(v: VerificationQueueItem): VerificationRequestDto {
  return {
    id: v.id,
    organizationId: v.organizationId,
    businessName: v.businessName,
    businessSlug: v.businessSlug,
    businessStatus: v.businessStatus,
    status: v.status,
    documentFileIds: [...v.documentFileIds],
    notes: v.notes,
    requestedBy: v.requestedBy,
    decidedBy: v.decidedBy,
    decidedAt: isoOrNull(v.decidedAt),
    reason: v.reason,
    createdAt: iso(v.createdAt),
  };
}

export function toPlatformAdminDto(a: PlatformAdminMember): PlatformAdminDto {
  return {
    userId: a.userId,
    grantedBy: a.grantedBy,
    grantedAt: iso(a.grantedAt),
    displayName: a.displayName,
    email: a.email,
  };
}

export function toCategoryDto(c: PlatformCategory): CategoryDto {
  return {
    key: c.key,
    parentKey: c.parentKey,
    nameEn: c.nameEn,
    nameHi: c.nameHi,
    icon: c.icon,
    sortOrder: c.sortOrder,
    isActive: c.isActive,
    version: c.version,
  };
}

export function toCategoryNodeDto(n: CategoryNode): CategoryNodeDto {
  return { ...toCategoryDto(n), children: n.children.map(toCategoryNodeDto) };
}

export function toModerationCaseDto(c: ModerationCase): ModerationCaseDto {
  return {
    id: c.id,
    subjectType: c.subjectType,
    subjectId: c.subjectId,
    organizationId: c.organizationId,
    reporterUserId: c.reporterUserId,
    reason: c.reason,
    details: c.details,
    status: c.status,
    decision: c.decision,
    decisionNote: c.decisionNote,
    decidedBy: c.decidedBy,
    decidedAt: isoOrNull(c.decidedAt),
    createdAt: iso(c.createdAt),
    openReportsForSubject: c.openReportsForSubject,
  };
}

export function toRiskSignalDto(s: RiskSignal): RiskSignalDto {
  return {
    id: s.id,
    organizationId: s.organizationId,
    kind: s.kind,
    subjectType: s.subjectType,
    subjectId: s.subjectId,
    customerId: s.customerId,
    score: s.score,
    details: { ...s.details },
    source: s.source,
    dedupeKey: s.dedupeKey,
    status: s.status,
    resolutionNote: s.resolutionNote,
    resolvedBy: s.resolvedBy,
    resolvedAt: isoOrNull(s.resolvedAt),
    createdAt: iso(s.createdAt),
  };
}

export function toBlocklistEntryDto(e: BlocklistEntry, now: Date): BlocklistEntryDto {
  return {
    id: e.id,
    kind: e.kind,
    value: e.value,
    reason: e.reason,
    addedBy: e.addedBy,
    expiresAt: isoOrNull(e.expiresAt),
    riskSignalId: e.riskSignalId,
    createdAt: iso(e.createdAt),
    active: isBlocklistEntryActive(e, now),
  };
}

export function toBlocklistMatchDto(m: BlocklistMatch): BlocklistMatchDto {
  return {
    entryId: m.entryId,
    kind: m.kind,
    value: m.value,
    reason: m.reason,
    expiresAt: isoOrNull(m.expiresAt),
  };
}

export function toGrantDto(g: ImpersonationGrant): ImpersonationGrantDto {
  return {
    tokenId: g.tokenId,
    sessionId: g.sessionId,
    adminUserId: g.adminUserId,
    targetUserId: g.targetUserId,
    organizationId: g.organizationId,
    consentReference: g.consentReference,
    expiresAt: iso(g.expiresAt),
    endedAt: isoOrNull(g.endedAt),
  };
}

export function toJobRunDto(r: JobRun): JobRunDto {
  return {
    id: r.id,
    name: r.name,
    status: r.status,
    startedAt: iso(r.startedAt),
    finishedAt: isoOrNull(r.finishedAt),
    durationMs: jobRunDurationMs(r),
    error: r.error,
    meta: { ...r.meta },
  };
}

export function toWebhookLogDto(w: WebhookLog): WebhookLogDto {
  return {
    id: w.id,
    provider: w.provider,
    providerEventId: w.providerEventId,
    eventType: w.eventType,
    signatureValid: w.signatureValid,
    receivedAt: iso(w.receivedAt),
    processedAt: isoOrNull(w.processedAt),
    processingError: w.processingError,
    state: webhookState(w),
    payload: w.payload,
  };
}

export function toFailedEventDto(e: FailedOutboxEvent): FailedEventDto {
  return {
    id: e.id,
    name: e.name,
    version: e.version,
    organizationId: e.organizationId,
    occurredAt: iso(e.occurredAt),
    attempts: e.attempts,
    lastError: e.lastError,
    createdAt: iso(e.createdAt),
  };
}

export function toAdminActionDto(a: PlatformAdminAction): AdminActionDto {
  return {
    id: a.id,
    adminUserId: a.adminUserId,
    action: a.action,
    targetType: a.targetType,
    targetId: a.targetId,
    organizationId: a.organizationId,
    details: { ...a.details },
    correlationId: a.correlationId,
    auditEntryId: a.auditEntryId,
    at: iso(a.at),
  };
}

export function toSystemHealthDto(report: SystemHealthReport): SystemHealthDto {
  const s = report.snapshot;
  return {
    overall: report.overall,
    generatedAt: iso(s.generatedAt),
    checks: report.checks.map((c) => ({ ...c, subjects: [...c.subjects] })),
    queue: { ...s.queue },
    outbox: {
      undispatched: s.outbox.undispatched,
      failed: s.outbox.failed,
      oldestUndispatchedAt: isoOrNull(s.outbox.oldestUndispatchedAt),
    },
    cron: {
      available: s.cron.available,
      failuresLast24h: s.cron.failuresLast24h,
      recentRuns: s.cron.recentRuns.map((r) => ({
        jobName: r.jobName,
        status: r.status,
        startedAt: isoOrNull(r.startedAt),
        finishedAt: isoOrNull(r.finishedAt),
        message: r.message,
      })),
    },
    jobs: s.jobs.map((j) => ({
      name: j.name,
      lastStatus: j.lastStatus,
      lastStartedAt: iso(j.lastStartedAt),
      lastFinishedAt: isoOrNull(j.lastFinishedAt),
      failuresLast24h: j.failuresLast24h,
      running: j.running,
    })),
  };
}
