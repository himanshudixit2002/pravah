import { z } from 'zod';
import { MAX_JOB_CODES } from '../domain/code-job';
import { MAX_CODE_LENGTH, MIN_CODE_LENGTH } from '../domain/codes';
import { MAX_COUPON_USES } from '../domain/coupon';
import { REDEMPTION_REASONS, REDEMPTION_ROUTES } from '../domain/redemption';
import {
  ACCOUNTING_TREATMENTS,
  CODE_JOB_KINDS,
  CODE_JOB_STATUSES,
  COUPON_STATUSES,
  COUPON_TYPES,
  RESERVATION_STATUSES,
  VOUCHER_STATUSES,
} from '../domain/types';
import {
  ClientHintsSchema,
  IsoDateTimeSchema,
  MoneyDtoSchema,
  PageInputSchema,
  PositiveMoneyInputSchema,
  UuidSchema,
  pageOf,
} from './common';

const CodeInputSchema = z.string().trim().min(4).max(64);

/** A cart as the POS or checkout sees it (amounts as priced, before coupons and vouchers). */
export const CartInputSchema = z.object({
  total: MoneyDtoSchema,
  branchId: UuidSchema.nullable().optional(),
  customerId: UuidSchema.nullable().optional(),
  lines: z
    .array(
      z.object({
        productId: UuidSchema.nullable(),
        variantId: UuidSchema.nullable().optional(),
        categoryId: UuidSchema.nullable(),
        quantityScaled: z.string().regex(/^\d{1,12}$/),
        total: MoneyDtoSchema,
      }),
    )
    .max(500)
    .default([]),
  /** Rewards already applied to the cart, for stacking checks. */
  appliedCampaignIds: z.array(UuidSchema).max(20).default([]),
});
export type CartInput = z.input<typeof CartInputSchema>;

export const ValidateCodeInputSchema = ClientHintsSchema.extend({
  code: CodeInputSchema,
  route: z.enum(REDEMPTION_ROUTES).default('cart'),
  cart: CartInputSchema.optional(),
  customerId: UuidSchema.nullable().optional(),
  branchId: UuidSchema.nullable().optional(),
});
export type ValidateCodeInput = z.input<typeof ValidateCodeInputSchema>;

export const CodeValidationDtoSchema = z.object({
  code: z.string(),
  valid: z.boolean(),
  reasons: z.array(z.enum(REDEMPTION_REASONS)),
  kind: z.enum(['voucher', 'coupon']).nullable(),
  id: UuidSchema.nullable(),
  campaignId: UuidSchema.nullable(),
  campaignName: z.string().nullable(),
  amount: MoneyDtoSchema.nullable(),
  freeDelivery: z.boolean(),
  treatment: z.enum(ACCOUNTING_TREATMENTS).nullable(),
  expiresAt: IsoDateTimeSchema.nullable(),
});
export type CodeValidationDto = z.infer<typeof CodeValidationDtoSchema>;

export const ApplyRewardInputSchema = z.object({
  code: CodeInputSchema,
  invoiceId: UuidSchema,
  idempotencyKey: z.string().trim().min(8).max(200),
  cart: CartInputSchema,
});
export type ApplyRewardInput = z.input<typeof ApplyRewardInputSchema>;

export const ReservationDtoSchema = z.object({
  reservationId: UuidSchema,
  kind: z.enum(['voucher', 'coupon']),
  code: z.string(),
  campaignId: UuidSchema,
  invoiceId: UuidSchema,
  amount: MoneyDtoSchema.nullable(),
  treatment: z.enum(ACCOUNTING_TREATMENTS),
  status: z.enum(RESERVATION_STATUSES),
  expiresAt: IsoDateTimeSchema,
});
export type ReservationDto = z.infer<typeof ReservationDtoSchema>;

export const ReleaseReservationInputSchema = z.object({ reservationId: UuidSchema });
export type ReleaseReservationInput = z.input<typeof ReleaseReservationInputSchema>;

/** In-store redemption after billing: the scanned voucher QR, or the typed code. */
export const RedeemVoucherInputSchema = z
  .object({
    qrPayload: z.string().trim().min(10).max(300).optional(),
    code: CodeInputSchema.optional(),
    invoiceId: UuidSchema.nullable().optional(),
    branchId: UuidSchema.nullable().optional(),
    customerId: UuidSchema.nullable().optional(),
    idempotencyKey: z.string().trim().min(8).max(200),
  })
  .refine((v) => (v.qrPayload === undefined) !== (v.code === undefined), 'send either qrPayload or code');
export type RedeemVoucherInput = z.input<typeof RedeemVoucherInputSchema>;

export const RedemptionDtoSchema = z.object({
  voucherId: UuidSchema,
  code: z.string(),
  campaignId: UuidSchema,
  value: MoneyDtoSchema,
  treatment: z.enum(ACCOUNTING_TREATMENTS),
  invoiceId: UuidSchema.nullable(),
  redeemedAt: IsoDateTimeSchema,
  replayed: z.boolean(),
});
export type RedemptionDto = z.infer<typeof RedemptionDtoSchema>;

export const CreateCouponInputSchema = z.object({
  campaignId: UuidSchema,
  code: CodeInputSchema,
  type: z.enum(COUPON_TYPES),
  maxUses: z.number().int().min(1).max(MAX_COUPON_USES).nullable().default(null),
  customerId: UuidSchema.nullable().default(null),
  discount: z.unknown().optional(),
  expiresAt: IsoDateTimeSchema.nullable().default(null),
});
export type CreateCouponInput = z.input<typeof CreateCouponInputSchema>;

export const SetCouponStatusInputSchema = z.object({
  couponId: UuidSchema,
  status: z.enum(['active', 'paused', 'archived']),
  expectedVersion: z.number().int().positive(),
});
export type SetCouponStatusInput = z.input<typeof SetCouponStatusInputSchema>;

export const CouponDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  campaignId: UuidSchema,
  code: z.string(),
  type: z.enum(COUPON_TYPES),
  maxUses: z.number().int().nullable(),
  usedCount: z.number().int(),
  customerId: UuidSchema.nullable(),
  hasOwnDiscount: z.boolean(),
  status: z.enum(COUPON_STATUSES),
  expiresAt: IsoDateTimeSchema.nullable(),
  version: z.number().int(),
  createdAt: IsoDateTimeSchema,
});
export type CouponDto = z.infer<typeof CouponDtoSchema>;
export const CouponPageDtoSchema = pageOf(CouponDtoSchema);

export const ListCouponsInputSchema = PageInputSchema.extend({
  campaignId: UuidSchema.optional(),
  status: z.enum(COUPON_STATUSES).optional(),
});
export type ListCouponsInput = z.input<typeof ListCouponsInputSchema>;

export const StartCodeGenerationInputSchema = z.object({
  campaignId: UuidSchema,
  kind: z.enum(CODE_JOB_KINDS),
  count: z.number().int().min(1).max(MAX_JOB_CODES),
  prefix: z.string().regex(/^[A-Z0-9]{1,12}$/).nullable().default(null),
  length: z.number().int().min(MIN_CODE_LENGTH).max(MAX_CODE_LENGTH).optional(),
  voucherValue: PositiveMoneyInputSchema.nullable().default(null),
  giftId: UuidSchema.nullable().default(null),
  tierKey: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/).nullable().default(null),
  expiresAt: IsoDateTimeSchema.nullable().default(null),
});
export type StartCodeGenerationInput = z.input<typeof StartCodeGenerationInputSchema>;

export const CodeJobDtoSchema = z.object({
  id: UuidSchema,
  campaignId: UuidSchema,
  kind: z.enum(CODE_JOB_KINDS),
  count: z.number().int(),
  generated: z.number().int(),
  status: z.enum(CODE_JOB_STATUSES),
  prefix: z.string().nullable(),
  length: z.number().int(),
  fileId: UuidSchema.nullable(),
  error: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  completedAt: IsoDateTimeSchema.nullable(),
});
export type CodeJobDto = z.infer<typeof CodeJobDtoSchema>;

export const CodeJobRefInputSchema = z.object({ jobId: UuidSchema });
export type CodeJobRefInput = z.input<typeof CodeJobRefInputSchema>;

export const RunCodeJobsInputSchema = z.object({ maxJobs: z.number().int().min(1).max(20).default(5) });
export type RunCodeJobsInput = z.input<typeof RunCodeJobsInputSchema>;

export const ClaimVoucherCodeInputSchema = z.object({ organizationId: UuidSchema, code: CodeInputSchema });
export type ClaimVoucherCodeInput = z.input<typeof ClaimVoucherCodeInputSchema>;

export const JobBatchInputSchema = z.object({ limit: z.number().int().min(1).max(5000).default(500) });
export type JobBatchInput = z.input<typeof JobBatchInputSchema>;

export const VoucherDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  campaignId: UuidSchema,
  code: z.string(),
  codeType: z.enum(['single_use', 'customer_bound']),
  status: z.enum(VOUCHER_STATUSES),
  customerId: UuidSchema.nullable(),
  value: MoneyDtoSchema.nullable(),
  giftId: UuidSchema.nullable(),
  tierKey: z.string().nullable(),
  issuedAt: IsoDateTimeSchema.nullable(),
  claimedAt: IsoDateTimeSchema.nullable(),
  redeemedAt: IsoDateTimeSchema.nullable(),
  expiresAt: IsoDateTimeSchema.nullable(),
  revokedAt: IsoDateTimeSchema.nullable(),
  revokeReason: z.string().nullable(),
  sourceInvoiceId: UuidSchema.nullable(),
  redeemedInvoiceId: UuidSchema.nullable(),
  redeemedBranchId: UuidSchema.nullable(),
  version: z.number().int(),
  createdAt: IsoDateTimeSchema,
});
export type VoucherDto = z.infer<typeof VoucherDtoSchema>;
export const VoucherPageDtoSchema = pageOf(VoucherDtoSchema);
export type VoucherPageDto = z.infer<typeof VoucherPageDtoSchema>;

export const ListVouchersInputSchema = PageInputSchema.extend({
  campaignId: UuidSchema.optional(),
  status: z.enum(VOUCHER_STATUSES).optional(),
  customerId: UuidSchema.optional(),
  code: z.string().trim().min(2).max(64).optional(),
});
export type ListVouchersInput = z.input<typeof ListVouchersInputSchema>;
