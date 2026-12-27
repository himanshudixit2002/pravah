import { type Id } from '@pravah/kernel';

/** Identifiers owned by this context. Every one is a UUID branded with its aggregate. */
export type CampaignId = Id<'CampaignId'>;
export type VoucherId = Id<'VoucherId'>;
export type CouponId = Id<'CouponId'>;
export type ClaimId = Id<'ClaimId'>;
export type RewardGrantId = Id<'RewardGrantId'>;
export type TraceId = Id<'TraceId'>;
export type CodeJobId = Id<'CodeJobId'>;
export type ReservationId = Id<'ReservationId'>;
export type ImportedSaleId = Id<'ImportedSaleId'>;
/** A sales invoice id (owned by `@pravah/sales`; rewards only stores it). */
export type InvoiceId = Id<'InvoiceId'>;

export const DEFAULT_CURRENCY = 'INR';

/** Campaign status workflow (SPEC: draft → scheduled → active → paused → ended → archived). */
export const CAMPAIGN_STATUSES = [
  'draft',
  'scheduled',
  'active',
  'paused',
  'ended',
  'archived',
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const CAMPAIGN_EVENTS = [
  'schedule',
  'unschedule',
  'activate',
  'pause',
  'resume',
  'end',
  'archive',
] as const;
export type CampaignEvent = (typeof CAMPAIGN_EVENTS)[number];

/** How a campaign combines with others for the same purchase (see `campaign/stacking.ts`). */
export const STACKING_MODES = ['allow', 'exclusive', 'priority'] as const;
export type StackingMode = (typeof STACKING_MODES)[number];

/** ADR-0012: a voucher is a price reduction on the invoice or a payment after billing. */
export const ACCOUNTING_TREATMENTS = ['discount_allowed', 'promotional_expense'] as const;
export type AccountingTreatment = (typeof ACCOUNTING_TREATMENTS)[number];

/** What happens to rewards already consumed when their source invoice is voided or refunded. */
export const ON_REFUND_POLICIES = ['ignore', 'revoke_points', 'flag'] as const;
export type OnRefundPolicy = (typeof ON_REFUND_POLICIES)[number];

/** Matches `CampaignEnded.reason` in the event catalog. */
export const CAMPAIGN_END_REASONS = ['schedule', 'budget_exhausted', 'issuance_cap', 'manual'] as const;
export type CampaignEndReason = (typeof CAMPAIGN_END_REASONS)[number];

/** Voucher lifecycle (SPEC: generated → issued → claimed → redeemed, or expired or revoked). */
export const VOUCHER_STATUSES = [
  'generated',
  'issued',
  'claimed',
  'redeemed',
  'expired',
  'revoked',
] as const;
export type VoucherStatus = (typeof VOUCHER_STATUSES)[number];

/** A voucher is redeemed once: either bound to one customer or a single-use code anyone may claim. */
export const VOUCHER_CODE_TYPES = ['single_use', 'customer_bound'] as const;
export type VoucherCodeType = (typeof VOUCHER_CODE_TYPES)[number];

export const COUPON_TYPES = ['single', 'multi', 'customer_bound', 'public'] as const;
export type CouponType = (typeof COUPON_TYPES)[number];

export const COUPON_STATUSES = ['active', 'paused', 'exhausted', 'expired', 'archived'] as const;
export type CouponStatus = (typeof COUPON_STATUSES)[number];

/** The three claim routes of SPEC "Claiming vouchers with an invoice". */
export const CLAIM_METHODS = ['invoice_qr', 'invoice_number', 'external_upload'] as const;
export type ClaimMethod = (typeof CLAIM_METHODS)[number];

export const CLAIM_STATUSES = [
  'submitted',
  'under_review',
  'approved',
  'rejected',
  'auto_matched',
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/** Matches `VoucherRevoked.reason`. */
export const REVOKE_REASONS = ['invoice_voided', 'refund', 'fraud', 'manual'] as const;
export type RevokeReason = (typeof REVOKE_REASONS)[number];

/** Matches `RewardGranted.sourceType`. */
export const GRANT_SOURCE_TYPES = [
  'invoice',
  'claim',
  'referral',
  'manual',
  'birthday',
  'visit',
] as const;
export type GrantSourceType = (typeof GRANT_SOURCE_TYPES)[number];

/** Matches `RewardTypeSchema` in the event catalog. */
export const REWARD_TYPES = [
  'coupon',
  'voucher',
  'draw_entries',
  'points',
  'points_multiplier',
  'instant_win_play',
  'tier_upgrade',
  'discount',
  'free_item',
  'free_delivery',
] as const;
export type RewardType = (typeof REWARD_TYPES)[number];

export const VELOCITY_SCOPES = ['customer', 'device', 'ip'] as const;
export type VelocityScope = (typeof VELOCITY_SCOPES)[number];

/** A checkout hold on a voucher or a coupon use, consumed when the invoice is issued. */
export const RESERVATION_STATUSES = ['held', 'consumed', 'released', 'expired'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const CODE_JOB_STATUSES = ['queued', 'running', 'completed', 'failed'] as const;
export type CodeJobStatus = (typeof CODE_JOB_STATUSES)[number];

/** Bulk jobs mint unassigned vouchers (state `generated`) or single-use coupons. */
export const CODE_JOB_KINDS = ['voucher', 'coupon'] as const;
export type CodeJobKind = (typeof CODE_JOB_KINDS)[number];

/** Claims scoring at or above this go to the manual review queue (brief: ≥ 60). */
export const REVIEW_THRESHOLD = 60;

/** Permission keys (registered by the foundation migration). */
export const PERMISSIONS = {
  campaignView: 'campaign.view',
  campaignManage: 'campaign.manage',
  campaignPublish: 'campaign.publish',
  voucherRedeem: 'voucher.redeem',
  claimReview: 'claim.review',
} as const;

export function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}
