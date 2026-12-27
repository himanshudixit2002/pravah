import { type OnRefundPolicy, type RewardType, type VoucherStatus } from './types';

/** One reward granted from the invoice being clawed back. */
export interface ClawbackGrant {
  readonly grantId: string;
  readonly campaignId: string;
  readonly rewardType: RewardType;
  /** The voucher's status for voucher rewards; null for others. */
  readonly voucherStatus: VoucherStatus | null;
  readonly policy: OnRefundPolicy;
}

export type ClawbackAction =
  /** An unredeemed voucher: revoked automatically, whatever the policy. */
  | { readonly kind: 'revoke_voucher'; readonly grantId: string }
  /** A consumed points reward under `revoke_points`: `RewardRevoked` lets engagement reverse it. */
  | { readonly kind: 'revoke_reward'; readonly grantId: string }
  /** A consumed reward under `flag`: a risk signal for the business and platform to review. */
  | { readonly kind: 'flag'; readonly grantId: string }
  | { readonly kind: 'ignore'; readonly grantId: string };

const OPEN: readonly VoucherStatus[] = ['generated', 'issued', 'claimed'];
const REVERSIBLE: readonly RewardType[] = ['points', 'points_multiplier'];

/**
 * SPEC "Clawback": when the source invoice is voided or refunded, unredeemed rewards are revoked
 * automatically; the campaign's `onRefund` decides what happens to consumed ones:
 * - `ignore`: nothing;
 * - `revoke_points`: points (and multipliers) are reversed through `RewardRevoked`;
 * - `flag`: every consumed reward is flagged for review.
 * Draw entries are handled by engagement itself (eligibility re-check at draw time).
 */
export function planClawback(grants: readonly ClawbackGrant[]): readonly ClawbackAction[] {
  return grants.map((g): ClawbackAction => {
    if (g.rewardType === 'voucher' && g.voucherStatus !== null && OPEN.includes(g.voucherStatus)) {
      return { kind: 'revoke_voucher', grantId: g.grantId };
    }
    if (g.rewardType === 'voucher' && g.voucherStatus !== 'redeemed') {
      return { kind: 'ignore', grantId: g.grantId };
    }
    if (g.policy === 'revoke_points' && REVERSIBLE.includes(g.rewardType)) {
      return { kind: 'revoke_reward', grantId: g.grantId };
    }
    if (g.policy === 'flag') return { kind: 'flag', grantId: g.grantId };
    return { kind: 'ignore', grantId: g.grantId };
  });
}
