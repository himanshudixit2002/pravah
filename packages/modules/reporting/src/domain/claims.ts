import { type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type FunnelCounter } from './campaigns';
import { supersedes } from './precedence';

export const CLAIM_STATUSES = ['submitted', 'approved', 'rejected'] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/** A decision always outranks the submission, whatever order the events arrive in. */
export function claimStatusRank(status: ClaimStatus): number {
  return status === 'submitted' ? 0 : 1;
}

export interface ClaimChange {
  readonly kind: ClaimStatus;
  readonly organizationId: OrganizationId;
  readonly claimId: string;
  readonly campaignId: string | null;
  readonly customerId: CustomerId;
  /** Known from `ClaimSubmitted` only. */
  readonly requiresReview: boolean | null;
  readonly at: Date;
}

export interface ClaimState {
  readonly organizationId: OrganizationId;
  readonly claimId: string;
  readonly campaignId: string | null;
  readonly customerId: CustomerId;
  readonly requiresReview: boolean;
  readonly status: ClaimStatus;
  readonly statusAt: Date;
  readonly submittedAt: Date | null;
}

export function applyClaimChange(state: ClaimState | null, change: ClaimChange): ClaimState {
  const base: ClaimState = state ?? {
    organizationId: change.organizationId,
    claimId: change.claimId,
    campaignId: change.campaignId,
    customerId: change.customerId,
    requiresReview: change.requiresReview ?? false,
    status: change.kind,
    statusAt: change.at,
    submittedAt: change.kind === 'submitted' ? change.at : null,
  };
  return {
    ...base,
    campaignId: base.campaignId ?? change.campaignId,
    requiresReview: change.requiresReview ?? base.requiresReview,
    submittedAt: change.kind === 'submitted' ? change.at : base.submittedAt,
    status: decisionWins(base, change) ? change.kind : base.status,
    statusAt: decisionWins(base, change) ? change.at : base.statusAt,
  };
}

/**
 * A submission never overrides a decision (claims are decided once, after submission); between two
 * decisions the later one wins, so a reversal recorded by rewards is honoured in any order.
 */
function decisionWins(current: ClaimState, change: ClaimChange): boolean {
  if (change.kind === 'submitted') return false;
  if (current.status === 'submitted') return true;
  return supersedes(
    { at: change.at, rank: claimStatusRank(change.kind) },
    { at: current.statusAt, rank: claimStatusRank(current.status) },
  );
}

/** The funnel counter each claim event increments. */
export function claimCounter(kind: ClaimStatus): FunnelCounter {
  switch (kind) {
    case 'submitted':
      return 'claimsSubmitted';
    case 'approved':
      return 'claimed';
    case 'rejected':
      return 'claimsRejected';
  }
}

export function isAwaitingReview(state: ClaimState): boolean {
  return state.status === 'submitted' && state.requiresReview;
}
