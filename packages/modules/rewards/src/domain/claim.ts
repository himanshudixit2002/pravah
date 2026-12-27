import {
  err,
  ok,
  type CustomerId,
  type DomainError,
  type Money,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { RewardsErrors } from './errors';
import { pendingEvent, type PendingEvent } from './pending-event';
import { type RiskFactor } from './risk';
import { defineStateMachine } from './state-machine';
import {
  REVIEW_THRESHOLD,
  type CampaignId,
  type ClaimId,
  type ClaimMethod,
  type ClaimStatus,
  type ImportedSaleId,
} from './types';

export const CLAIM_EVENTS = ['route_to_review', 'auto_match', 'approve', 'reject'] as const;
export type ClaimEvent = (typeof CLAIM_EVENTS)[number];

/**
 * submitted → under_review → approved | rejected | auto_matched. A verified, low-risk claim is
 * auto-matched at once; anything risky (score ≥ 60) or unverifiable waits in the review queue, where a
 * later sales import can still auto-match it.
 */
export const claimStatusMachine = defineStateMachine<ClaimStatus, ClaimEvent>({
  submitted: {
    route_to_review: 'under_review',
    auto_match: 'auto_matched',
    approve: 'approved',
    reject: 'rejected',
  },
  under_review: { approve: 'approved', reject: 'rejected', auto_match: 'auto_matched' },
  approved: {},
  rejected: {},
  auto_matched: {},
});

/** Live claims block a duplicate for the same purchase and campaign. */
export const LIVE_CLAIM_STATUSES: readonly ClaimStatus[] = ['submitted', 'under_review', 'approved', 'auto_matched'];
export const PENDING_CLAIM_STATUSES: readonly ClaimStatus[] = ['submitted', 'under_review'];

export const AUTO_MATCH_ACTOR = 'system:auto_match';
export const MIN_REJECTION_REASON = 3;
export const MAX_REJECTION_REASON = 500;

export interface ClaimProps {
  readonly id: ClaimId;
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly userId: UserId;
  /** Null: evaluate every active campaign. */
  readonly campaignId: CampaignId | null;
  readonly method: ClaimMethod;
  readonly invoiceId: string | null;
  readonly invoiceNumber: string | null;
  readonly invoiceAmount: Money | null;
  /** `YYYY-MM-DD` of the purchase. */
  readonly invoiceDate: string | null;
  readonly fingerprint: string;
  readonly fileIds: readonly string[];
  readonly status: ClaimStatus;
  readonly riskScore: number;
  readonly riskFactors: readonly RiskFactor[];
  readonly reviewerId: UserId | null;
  readonly decisionReason: string | null;
  readonly submittedAt: Date;
  readonly decidedAt: Date | null;
  readonly deviceId: string | null;
  readonly ip: string | null;
  readonly importedSaleId: ImportedSaleId | null;
  readonly version: number;
}

/** Initial status: verified and below the review threshold is auto-matched; everything else is queued. */
export function initialClaimStatus(verified: boolean, riskScore: number): ClaimStatus {
  if (riskScore >= REVIEW_THRESHOLD) return 'under_review';
  return verified ? 'auto_matched' : 'under_review';
}

export function claimSubmittedEvent(claim: ClaimProps): PendingEvent<'ClaimSubmitted'> {
  return pendingEvent('ClaimSubmitted', {
    organizationId: claim.organizationId,
    claimId: claim.id,
    customerId: claim.customerId,
    campaignId: claim.campaignId,
    method: claim.method,
    invoiceId: claim.invoiceId,
    riskScore: claim.riskScore,
    requiresReview: claim.status === 'under_review',
    submittedAt: claim.submittedAt.toISOString(),
  });
}

export function claimApprovedEvent(claim: ClaimProps): PendingEvent<'ClaimApproved'> {
  return pendingEvent('ClaimApproved', {
    organizationId: claim.organizationId,
    claimId: claim.id,
    customerId: claim.customerId,
    campaignId: claim.campaignId,
    invoiceId: claim.invoiceId,
    approvedBy: claim.reviewerId ?? AUTO_MATCH_ACTOR,
    approvedAt: (claim.decidedAt ?? claim.submittedAt).toISOString(),
  });
}

export function claimRejectedEvent(claim: ClaimProps): PendingEvent<'ClaimRejected'> {
  return pendingEvent('ClaimRejected', {
    organizationId: claim.organizationId,
    claimId: claim.id,
    customerId: claim.customerId,
    campaignId: claim.campaignId,
    reason: claim.decisionReason ?? '',
    rejectedBy: claim.reviewerId ?? AUTO_MATCH_ACTOR,
    rejectedAt: (claim.decidedAt ?? claim.submittedAt).toISOString(),
  });
}

export type ClaimDecision =
  | { readonly decision: 'approve'; readonly reason: string | null }
  | { readonly decision: 'reject'; readonly reason: string };

/** A reviewer's decision (or an auto-match from a sales import): validated, stamped, with its event. */
export function decideClaim(
  claim: ClaimProps,
  decision: ClaimDecision | { readonly decision: 'auto_match'; readonly importedSaleId: ImportedSaleId | null },
  reviewerId: UserId | null,
  at: Date,
): Result<{ readonly claim: ClaimProps; readonly events: readonly PendingEvent[] }, DomainError> {
  if (!claimStatusMachine.canTransition(claim.status, 'approve')) {
    return err(RewardsErrors.ClaimAlreadyDecided({ status: claim.status }));
  }
  if (decision.decision === 'reject') {
    const reason = decision.reason.trim();
    if (reason.length < MIN_REJECTION_REASON || reason.length > MAX_REJECTION_REASON) {
      return err(RewardsErrors.ClaimReasonRequired({ min: MIN_REJECTION_REASON, max: MAX_REJECTION_REASON }));
    }
    const decided: ClaimProps = {
      ...claim,
      status: 'rejected',
      reviewerId,
      decisionReason: reason,
      decidedAt: at,
      version: claim.version + 1,
    };
    return ok({ claim: decided, events: [claimRejectedEvent(decided)] });
  }
  const event: ClaimEvent = decision.decision === 'approve' ? 'approve' : 'auto_match';
  const next = claimStatusMachine.transition(claim.status, event);
  if (!next.ok) return next;
  const note = decision.decision === 'approve' ? (decision.reason?.trim() ?? '') : '';
  const decided: ClaimProps = {
    ...claim,
    status: next.value,
    reviewerId: decision.decision === 'approve' ? reviewerId : null,
    decisionReason: note.length > 0 ? note : null,
    importedSaleId: decision.decision === 'auto_match' ? decision.importedSaleId : claim.importedSaleId,
    decidedAt: at,
    version: claim.version + 1,
  };
  return ok({ claim: decided, events: [claimApprovedEvent(decided)] });
}
