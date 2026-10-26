import {
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type BusinessStatus } from './business';
import { PlatformAdminErrors } from './errors';
import { pendingEvent, type PendingEvent } from './pending-event';
import { defineStateMachine } from './state-machine';
import { optionalNote, requireReason } from './validation';

export const VERIFICATION_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export const VERIFICATION_DECISIONS = ['approved', 'rejected'] as const;
export type VerificationDecision = (typeof VERIFICATION_DECISIONS)[number];

/** Same table as the organizations context's `verificationStatusMachine`: decided once. */
export const verificationDecisionMachine = defineStateMachine<
  VerificationStatus,
  VerificationDecision
>({
  pending: { approved: 'approved', rejected: 'rejected' },
  approved: {},
  rejected: {},
});

/**
 * A verified-badge request as the review queue sees it: the organizations context's
 * `verification_requests` row joined with the business it belongs to.
 */
export interface VerificationQueueItem {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly businessName: string;
  readonly businessSlug: string;
  readonly businessStatus: BusinessStatus;
  readonly status: VerificationStatus;
  readonly documentFileIds: readonly string[];
  readonly notes: string | null;
  readonly requestedBy: UserId | null;
  readonly decidedBy: UserId | null;
  readonly decidedAt: Date | null;
  readonly reason: string | null;
  readonly createdAt: Date;
}

export interface VerificationQueueFilter {
  /** Defaults to `pending` (the review queue, oldest first); other statuses list newest first. */
  readonly status?: VerificationStatus | 'all' | undefined;
  readonly organizationId?: OrganizationId | undefined;
}

export interface VerificationOutcome {
  readonly decided: VerificationQueueItem;
  /** `VerificationDecided`, then `OrganizationVerified` on approval. */
  readonly events: readonly PendingEvent[];
}

/**
 * Decides a pending request. Rejections need a reason the business will read; approvals may carry
 * a note. Approval emits `OrganizationVerified` as well as `VerificationDecided`; the organizations
 * context stamps `verified_at` from either (first stamp wins).
 */
export function decideVerification(
  item: VerificationQueueItem,
  decision: VerificationDecision,
  rawReason: string | null | undefined,
  by: UserId,
  at: Date,
): Result<VerificationOutcome, DomainError> {
  if (item.status !== 'pending') {
    return err(PlatformAdminErrors.VerificationAlreadyDecided({ requestId: item.id }));
  }
  if (item.businessStatus === 'closed') {
    return err(PlatformAdminErrors.BusinessClosed({ organizationId: item.organizationId }));
  }
  const next = verificationDecisionMachine.transition(item.status, decision);
  if (!next.ok) return next;
  const reason = decision === 'rejected' ? requireReason(rawReason) : optionalNote(rawReason);
  if (!reason.ok) return reason;
  const decided: VerificationQueueItem = {
    ...item,
    status: next.value,
    decidedBy: by,
    decidedAt: at,
    reason: reason.value,
  };
  const events: PendingEvent[] = [
    pendingEvent('VerificationDecided', {
      organizationId: item.organizationId,
      requestId: item.id,
      decision,
      reason: reason.value,
      decidedBy: by,
      decidedAt: at.toISOString(),
    }),
  ];
  if (decision === 'approved') {
    events.push(
      pendingEvent('OrganizationVerified', {
        organizationId: item.organizationId,
        verifiedAt: at.toISOString(),
      }),
    );
  }
  return ok({ decided, events });
}
