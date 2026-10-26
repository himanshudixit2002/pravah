import {
  err,
  isUuid,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { PlatformAdminErrors } from './errors';
import { pendingEvent, type PendingEvent } from './pending-event';
import { defineStateMachine } from './state-machine';
import { invalid, optionalNote, requireReason } from './validation';

/** What can be reported. Adding a type needs this list, the SQL check and a registered handler. */
export const MODERATION_SUBJECT_TYPES = [
  'review',
  'listing',
  'product',
  'business',
  'campaign',
  'announcement',
] as const;
export type ModerationSubjectType = (typeof MODERATION_SUBJECT_TYPES)[number];

export const REPORT_REASONS = [
  'spam',
  'offensive',
  'fraud',
  'misleading',
  'prohibited',
  'privacy',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const MODERATION_STATUSES = ['open', 'actioned', 'dismissed'] as const;
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];

/** What an actioned case does to the content. */
export const MODERATION_ACTIONS = ['hide', 'remove'] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

export const MODERATION_OUTCOMES = ['actioned', 'dismissed'] as const;
export type ModerationOutcome = (typeof MODERATION_OUTCOMES)[number];

export const REPORT_DETAILS_MAX = 2000;

export const moderationStatusMachine = defineStateMachine<ModerationStatus, ModerationOutcome>({
  open: { actioned: 'actioned', dismissed: 'dismissed' },
  actioned: {},
  dismissed: {},
});

/** One report about one piece of content (cases about the same subject are decided together). */
export interface ModerationCase {
  readonly id: string;
  readonly subjectType: ModerationSubjectType;
  readonly subjectId: string;
  readonly organizationId: OrganizationId;
  readonly reporterUserId: UserId | null;
  readonly reason: ReportReason;
  readonly details: string | null;
  readonly status: ModerationStatus;
  readonly decision: ModerationAction | null;
  readonly decisionNote: string | null;
  readonly decidedBy: UserId | null;
  readonly decidedAt: Date | null;
  readonly createdAt: Date;
  /** Open reports about the same subject, this one included (queue prioritisation). */
  readonly openReportsForSubject: number;
}

export interface NewReport {
  readonly subjectType: ModerationSubjectType;
  readonly subjectId: string;
  readonly organizationId: OrganizationId;
  readonly reporterUserId: UserId;
  readonly reason: ReportReason;
  readonly details: string | null;
}

export interface ModerationFilter {
  readonly status?: ModerationStatus | undefined;
  readonly subjectType?: ModerationSubjectType | undefined;
  readonly organizationId?: OrganizationId | undefined;
}

/** Validates what a user reports; the business must own the subject when it is the business. */
export function validateReport(input: {
  readonly subjectType: ModerationSubjectType;
  readonly subjectId: string;
  readonly organizationId: OrganizationId;
  readonly reporterUserId: UserId;
  readonly reason: ReportReason;
  readonly details?: string | null | undefined;
}): Result<NewReport, DomainError> {
  if (!isUuid(input.subjectId)) return err(invalid('subjectId', 'must be a UUID'));
  if (input.subjectType === 'business' && input.subjectId !== input.organizationId) {
    return err(invalid('subjectId', 'a business report must name the business itself'));
  }
  const details = (input.details ?? '').trim();
  if (details.length > REPORT_DETAILS_MAX) {
    return err(invalid('details', `at most ${REPORT_DETAILS_MAX} characters`));
  }
  return ok({
    subjectType: input.subjectType,
    subjectId: input.subjectId.toLowerCase(),
    organizationId: input.organizationId,
    reporterUserId: input.reporterUserId,
    reason: input.reason,
    details: details.length === 0 ? null : details,
  });
}

/** Rate limit for reporting: at most `limit` reports per reporter in the trailing hour. */
export function isReportRateLimited(recentReports: number, limitPerHour: number): boolean {
  return recentReports >= limitPerHour;
}

export interface ModerationDecision {
  readonly outcome: ModerationOutcome;
  readonly action: ModerationAction | null;
  readonly note: string | null;
}

/** Actioned cases name what happens to the content and why; dismissals may carry a note. */
export function validateDecision(input: {
  readonly outcome: ModerationOutcome;
  readonly action?: ModerationAction | null | undefined;
  readonly note?: string | null | undefined;
}): Result<ModerationDecision, DomainError> {
  if (input.outcome === 'actioned') {
    if (input.action === null || input.action === undefined) {
      return err(invalid('action', 'choose hide or remove'));
    }
    const note = requireReason(input.note, 'note');
    if (!note.ok) return note;
    return ok({ outcome: 'actioned', action: input.action, note: note.value });
  }
  if (input.action !== null && input.action !== undefined) {
    return err(invalid('action', 'a dismissal takes no action'));
  }
  const note = optionalNote(input.note);
  if (!note.ok) return note;
  return ok({ outcome: 'dismissed', action: null, note: note.value });
}

/** Applies a decision to an open case (every open case of the subject gets the same decision). */
export function decideCase(
  current: ModerationCase,
  decision: ModerationDecision,
  by: UserId,
  at: Date,
): Result<ModerationCase, DomainError> {
  if (current.status !== 'open') {
    return err(PlatformAdminErrors.ModerationAlreadyDecided({ caseId: current.id }));
  }
  const next = moderationStatusMachine.transition(current.status, decision.outcome);
  if (!next.ok) return next;
  return ok({
    ...current,
    status: next.value,
    decision: decision.action,
    decisionNote: decision.note,
    decidedBy: by,
    decidedAt: at,
    openReportsForSubject: 0,
  });
}

/** `ReviewModerated.action` for a decision: dismissing a report approves the review. */
export function reviewModerationAction(
  decision: ModerationDecision,
): 'approved' | 'hidden' | 'removed' {
  if (decision.outcome === 'dismissed') return 'approved';
  return decision.action === 'remove' ? 'removed' : 'hidden';
}

/**
 * Events a decision publishes: reviews are moderated through `ReviewModerated` (the reviews module
 * consumes it, the audit log records it); every other subject type is handled synchronously by the
 * handler its owning module registered with the `ModerationActionPort`.
 */
export function moderationEvents(
  decided: ModerationCase,
  decision: ModerationDecision,
  by: UserId,
): readonly PendingEvent[] {
  if (decided.subjectType !== 'review') return [];
  return [
    pendingEvent('ReviewModerated', {
      organizationId: decided.organizationId,
      reviewId: decided.subjectId,
      action: reviewModerationAction(decision),
      reason: decision.note,
      moderatedBy: by,
    }),
  ];
}
