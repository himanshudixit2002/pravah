import { type Money } from '@pravah/kernel';

/**
 * ADR-0012: a coupon or voucher applied at checkout is a pre-supply discount (`discount_allowed`,
 * reduces the taxable value); a voucher accepted as payment for a bill priced in full is
 * `promotional_expense` (a tender: the invoice keeps its value and accounting books the expense
 * from rewards' `VoucherRedeemed`).
 */
export const REDEMPTION_TREATMENTS = ['discount_allowed', 'promotional_expense'] as const;
export type RedemptionTreatment = (typeof REDEMPTION_TREATMENTS)[number];

export const REDEMPTION_KINDS = ['coupon', 'voucher'] as const;
export type RedemptionKind = (typeof REDEMPTION_KINDS)[number];

/** Reasons the rewards module gives for refusing a code (rewards' `ValidateCode` vocabulary). */
export const REDEMPTION_REJECTIONS = [
  'CODE_NOT_FOUND',
  'EXPIRED',
  'ALREADY_REDEEMED',
  'NOT_FOR_CUSTOMER',
  'CAMPAIGN_INACTIVE',
  'MIN_SPEND_NOT_MET',
  'BRANCH_NOT_ELIGIBLE',
  'STACKING_NOT_ALLOWED',
  'DAILY_LIMIT_REACHED',
] as const;
export type RedemptionRejection = (typeof REDEMPTION_REJECTIONS)[number];

/** What a valid code is worth on this cart, before it is reserved. */
export interface RedemptionQuote {
  readonly code: string;
  readonly kind: RedemptionKind;
  readonly campaignId: string | null;
  readonly amount: Money;
  readonly treatment: RedemptionTreatment;
}

/**
 * A reserved redemption stored on the invoice (`applied_rewards`). Rewards' `InvoiceIssued` handler
 * finalises it; a failed checkout releases it.
 */
export interface AppliedReward extends RedemptionQuote {
  readonly reservationId: string;
}

export function discountRewards(rewards: readonly AppliedReward[]): AppliedReward[] {
  return rewards.filter((r) => r.treatment === 'discount_allowed');
}

export function tenderRewards(rewards: readonly AppliedReward[]): AppliedReward[] {
  return rewards.filter((r) => r.treatment === 'promotional_expense');
}
