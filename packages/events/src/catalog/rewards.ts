import { z } from 'zod';
import { defineEvent } from '../envelope';
import { IsoDateTimeSchema, MoneySchema, UuidSchema } from '../schemas';

export const RewardTypeSchema = z.enum([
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
]);

export const CampaignActivated = defineEvent(
  'CampaignActivated',
  1,
  z.object({
    organizationId: UuidSchema,
    campaignId: UuidSchema,
    name: z.string(),
    templateKey: z.string().nullable(),
    startsAt: IsoDateTimeSchema,
    endsAt: IsoDateTimeSchema.nullable(),
  }),
);

export const CampaignPaused = defineEvent(
  'CampaignPaused',
  1,
  z.object({ organizationId: UuidSchema, campaignId: UuidSchema }),
);

export const CampaignEnded = defineEvent(
  'CampaignEnded',
  1,
  z.object({
    organizationId: UuidSchema,
    campaignId: UuidSchema,
    reason: z.enum(['schedule', 'budget_exhausted', 'issuance_cap', 'manual']),
    endedAt: IsoDateTimeSchema,
  }),
);

/** The rule engine decided a customer earned something. One event per reward, with the explanation trace id. */
export const RewardGranted = defineEvent(
  'RewardGranted',
  1,
  z.object({
    organizationId: UuidSchema,
    campaignId: UuidSchema,
    ruleId: z.string(),
    customerId: UuidSchema,
    sourceType: z.enum(['invoice', 'claim', 'referral', 'manual', 'birthday', 'visit']),
    sourceId: UuidSchema.nullable(),
    rewardType: RewardTypeSchema,
    voucherId: UuidSchema.nullable(),
    couponId: UuidSchema.nullable(),
    drawEntries: z.number().int().nonnegative().nullable(),
    drawId: UuidSchema.nullable(),
    points: z.number().int().nullable(),
    pointsMultiplierBasisPoints: z.string().nullable(),
    instantWinPlayId: UuidSchema.nullable(),
    tierKey: z.string().nullable(),
    traceId: UuidSchema,
  }),
);

export const VoucherIssued = defineEvent(
  'VoucherIssued',
  1,
  z.object({
    organizationId: UuidSchema,
    voucherId: UuidSchema,
    campaignId: UuidSchema,
    customerId: UuidSchema,
    tierKey: z.string().nullable(),
    value: MoneySchema.nullable(),
    giftId: UuidSchema.nullable(),
    expiresAt: IsoDateTimeSchema.nullable(),
    sourceInvoiceId: UuidSchema.nullable(),
  }),
);

export const VoucherRedeemed = defineEvent(
  'VoucherRedeemed',
  1,
  z.object({
    organizationId: UuidSchema,
    voucherId: UuidSchema,
    campaignId: UuidSchema,
    customerId: UuidSchema,
    branchId: UuidSchema.nullable(),
    invoiceId: UuidSchema.nullable(),
    value: MoneySchema,
    accountingTreatment: z.enum(['discount_allowed', 'promotional_expense']),
    redeemedAt: IsoDateTimeSchema,
  }),
);

export const VoucherExpired = defineEvent(
  'VoucherExpired',
  1,
  z.object({
    organizationId: UuidSchema,
    voucherId: UuidSchema,
    campaignId: UuidSchema,
    customerId: UuidSchema,
    expiredAt: IsoDateTimeSchema,
  }),
);

export const VoucherRevoked = defineEvent(
  'VoucherRevoked',
  1,
  z.object({
    organizationId: UuidSchema,
    voucherId: UuidSchema,
    campaignId: UuidSchema,
    customerId: UuidSchema,
    reason: z.enum(['invoice_voided', 'refund', 'fraud', 'manual']),
    sourceInvoiceId: UuidSchema.nullable(),
  }),
);

/**
 * A customer-bound voucher expires soon (sent once per voucher by the `SendExpiryReminders` job);
 * notifications turns it into a push and inbox reminder.
 */
export const VoucherExpiring = defineEvent(
  'VoucherExpiring',
  1,
  z.object({
    organizationId: UuidSchema,
    voucherId: UuidSchema,
    campaignId: UuidSchema,
    customerId: UuidSchema,
    value: MoneySchema.nullable(),
    expiresAt: IsoDateTimeSchema,
  }),
);

/**
 * Clawback of a reward that was already consumed when its source invoice was voided or refunded, under
 * the campaign's `onRefund: 'revoke_points'` policy: engagement reverses the points it credited.
 */
export const RewardRevoked = defineEvent(
  'RewardRevoked',
  1,
  z.object({
    organizationId: UuidSchema,
    campaignId: UuidSchema,
    customerId: UuidSchema,
    grantId: UuidSchema,
    rewardType: RewardTypeSchema,
    points: z.number().int().nullable(),
    sourceInvoiceId: UuidSchema.nullable(),
    reason: z.enum(['invoice_voided', 'refund']),
    revokedAt: IsoDateTimeSchema,
  }),
);

export const CouponRedeemed = defineEvent(
  'CouponRedeemed',
  1,
  z.object({
    organizationId: UuidSchema,
    couponId: UuidSchema,
    campaignId: UuidSchema,
    customerId: UuidSchema.nullable(),
    invoiceId: UuidSchema.nullable(),
    discount: MoneySchema,
    redeemedAt: IsoDateTimeSchema,
  }),
);

export const ClaimSubmitted = defineEvent(
  'ClaimSubmitted',
  1,
  z.object({
    organizationId: UuidSchema,
    claimId: UuidSchema,
    customerId: UuidSchema,
    campaignId: UuidSchema.nullable(),
    method: z.enum(['invoice_qr', 'invoice_number', 'external_upload']),
    invoiceId: UuidSchema.nullable(),
    riskScore: z.number().int().min(0).max(100),
    requiresReview: z.boolean(),
    submittedAt: IsoDateTimeSchema,
  }),
);

export const ClaimApproved = defineEvent(
  'ClaimApproved',
  1,
  z.object({
    organizationId: UuidSchema,
    claimId: UuidSchema,
    customerId: UuidSchema,
    campaignId: UuidSchema.nullable(),
    invoiceId: UuidSchema.nullable(),
    approvedBy: z.string(),
    approvedAt: IsoDateTimeSchema,
  }),
);

export const ClaimRejected = defineEvent(
  'ClaimRejected',
  1,
  z.object({
    organizationId: UuidSchema,
    claimId: UuidSchema,
    customerId: UuidSchema,
    campaignId: UuidSchema.nullable(),
    reason: z.string(),
    rejectedBy: z.string(),
    rejectedAt: IsoDateTimeSchema,
  }),
);

export const rewardEvents = {
  CampaignActivated,
  CampaignPaused,
  CampaignEnded,
  RewardGranted,
  VoucherIssued,
  VoucherRedeemed,
  VoucherExpired,
  VoucherRevoked,
  VoucherExpiring,
  RewardRevoked,
  CouponRedeemed,
  ClaimSubmitted,
  ClaimApproved,
  ClaimRejected,
} as const;
