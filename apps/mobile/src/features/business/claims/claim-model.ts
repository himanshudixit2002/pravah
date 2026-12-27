import { type ClaimStatus } from '../data/gateways/rewards';

/** Rewards routes claims scoring 60 or more to manual review; below 30 is routine. */
export type RiskLevel = 'low' | 'medium' | 'high';

export function riskLevel(score: number): RiskLevel {
  if (score >= 60) return 'high';
  if (score >= 30) return 'medium';
  return 'low';
}

export const RISK_TONES = {
  low: 'success',
  medium: 'warning',
  high: 'danger',
} as const satisfies Record<RiskLevel, string>;

export const CLAIM_STATUS_TONES = {
  submitted: 'accent',
  under_review: 'info',
  approved: 'success',
  rejected: 'danger',
  auto_matched: 'success',
} as const satisfies Record<ClaimStatus, string>;

/** A decision is possible only while the claim waits for one. */
export function isDecidable(status: ClaimStatus): boolean {
  return status === 'submitted' || status === 'under_review';
}
