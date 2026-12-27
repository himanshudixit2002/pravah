import { type BadgeTone, type TimelineItem } from '@pravah/ui-native';
import { type ClaimDetail, type ClaimStatus, type GrantedReward } from '../data/rewards';

/** How a claim ended up, which decides the result sheet's headline and animation. */
export type ClaimOutcome = 'rewarded' | 'approved' | 'pending' | 'rejected';

export function claimOutcome(claim: Pick<ClaimDetail, 'status' | 'rewards'>): ClaimOutcome {
  switch (claim.status) {
    case 'approved':
    case 'auto_matched':
      return claim.rewards.length > 0 ? 'rewarded' : 'approved';
    case 'rejected':
      return 'rejected';
    case 'submitted':
    case 'under_review':
      return 'pending';
  }
}

export function claimTone(status: ClaimStatus): BadgeTone {
  switch (status) {
    case 'approved':
    case 'auto_matched':
      return 'success';
    case 'rejected':
      return 'danger';
    case 'under_review':
      return 'warning';
    case 'submitted':
      return 'info';
  }
}

export const CLAIM_STATUS_KEYS = {
  submitted: 'customer.claims.status.submitted',
  under_review: 'customer.claims.status.under_review',
  approved: 'customer.claims.status.approved',
  auto_matched: 'customer.claims.status.auto_matched',
  rejected: 'customer.claims.status.rejected',
} as const satisfies Record<ClaimStatus, string>;

/** Rewards the sheet can link to, in the order a customer cares about them. */
const REWARD_ORDER: readonly GrantedReward['kind'][] = [
  'instant_win_play',
  'voucher',
  'coupon',
  'draw_entries',
  'points',
  'points_multiplier',
  'tier_upgrade',
  'free_item',
  'free_delivery',
  'discount',
];

export function sortRewards(rewards: readonly GrantedReward[]): GrantedReward[] {
  return [...rewards].sort((a, b) => REWARD_ORDER.indexOf(a.kind) - REWARD_ORDER.indexOf(b.kind));
}

export interface ClaimStepLabels {
  readonly submitted: string;
  readonly review: string;
  readonly approved: string;
  readonly rejected: string;
}

/**
 * The claim's progress for the status timeline: submitted, (review), then the decision. A claim
 * matched automatically skips the review step.
 */
export function claimSteps(
  claim: Pick<ClaimDetail, 'status' | 'submittedAt' | 'decidedAt' | 'history'>,
  labels: ClaimStepLabels,
  formatTime: (iso: string) => string,
): TimelineItem[] {
  const reviewedAt = claim.history.find((change) => change.status === 'under_review')?.at ?? null;
  const steps: TimelineItem[] = [
    {
      id: 'submitted',
      title: labels.submitted,
      time: formatTime(claim.submittedAt),
      status: 'done',
    },
  ];
  if (claim.status !== 'auto_matched') {
    const decided = claim.status === 'approved' || claim.status === 'rejected';
    steps.push({
      id: 'review',
      title: labels.review,
      time: reviewedAt === null ? undefined : formatTime(reviewedAt),
      status: decided ? 'done' : 'active',
    });
  }
  const decidedTime = claim.decidedAt === null ? undefined : formatTime(claim.decidedAt);
  if (claim.status === 'rejected') {
    steps.push({ id: 'decision', title: labels.rejected, time: decidedTime, status: 'error' });
  } else {
    const approved = claim.status === 'approved' || claim.status === 'auto_matched';
    steps.push({
      id: 'decision',
      title: labels.approved,
      time: approved ? decidedTime : undefined,
      status: approved ? 'done' : 'pending',
    });
  }
  return steps;
}
