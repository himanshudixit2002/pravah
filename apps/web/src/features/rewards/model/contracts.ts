import { type MoneyJson } from '@pravah/kernel';

/**
 * The `@pravah/rewards` contract shapes the growth screens use: campaigns, templates, rule
 * validation, simulation, vouchers, coupons, bulk code jobs and the claims queue. They mirror
 * `packages/modules/rewards/src/contracts` field for field; the module's entry point does not export
 * them yet, so the screens are typed against this copy and `server/rewards-source.ts` is the one
 * place that meets the module. When the entry point exports the contracts, this file re-exports them.
 */
export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}

export interface PageInput {
  readonly limit?: number | undefined;
  readonly cursor?: string | undefined;
}

/** A translatable explanation: `key` + `params` for the catalogs, `text` as the English fallback. */
export interface DescriptionDto {
  readonly key: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly text: string;
}

// ------------------------------------------------------------------------------------ campaigns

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

/**
 * What a member can do to a campaign (`campaign.publish`): `activate` publishes a draft (scheduled
 * when its start is ahead) or starts a scheduled one now; the others follow the status workflow.
 */
export const CAMPAIGN_ACTIONS = ['activate', 'pause', 'resume', 'end', 'archive'] as const;
export type CampaignAction = (typeof CAMPAIGN_ACTIONS)[number];

export const STACKING_MODES = ['allow', 'exclusive', 'priority'] as const;
export type StackingMode = (typeof STACKING_MODES)[number];

export const ACCOUNTING_TREATMENTS = ['discount_allowed', 'promotional_expense'] as const;
export type AccountingTreatment = (typeof ACCOUNTING_TREATMENTS)[number];

export const ON_REFUND_POLICIES = ['ignore', 'revoke_points', 'flag'] as const;
export type OnRefundPolicy = (typeof ON_REFUND_POLICIES)[number];

export const CAMPAIGN_END_REASONS = ['schedule', 'budget_exhausted', 'issuance_cap', 'manual'] as const;
export type CampaignEndReason = (typeof CAMPAIGN_END_REASONS)[number];

export const TEMPLATE_KEYS = [
  'spend_get',
  'tiered_spend',
  'festival',
  'first_purchase',
  'nth_visit',
  'buy_x_get_y',
  'birthday',
  'win_back',
  'refer_a_friend',
  'draw_per_spend',
] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export interface ActiveHoursDto {
  readonly from: string;
  readonly to: string;
}

export interface ScheduleDto {
  readonly startsAt: string;
  readonly endsAt: string | null;
  readonly timezone: string;
  readonly activeDays: readonly number[];
  readonly activeHours: ActiveHoursDto | null;
}

export interface EligibilityDto {
  readonly branchIds: readonly string[];
  readonly productIds: readonly string[];
  readonly categoryIds: readonly string[];
  readonly segmentIds: readonly string[];
}

export interface CampaignDto {
  readonly id: string;
  readonly organizationId: string;
  readonly name: string;
  readonly description: string | null;
  readonly terms: string | null;
  readonly jurisdiction: string;
  readonly templateKey: string | null;
  readonly status: CampaignStatus;
  readonly schedule: ScheduleDto;
  readonly budget: MoneyJson | null;
  readonly spent: MoneyJson;
  readonly issuanceCap: number | null;
  readonly issuedCount: number;
  readonly perCustomerLimit: number | null;
  readonly perDayLimit: number | null;
  readonly eligibility: EligibilityDto;
  readonly stacking: StackingMode;
  readonly priority: number;
  readonly rules: unknown;
  readonly rulesVersion: number;
  readonly accountingTreatment: AccountingTreatment;
  readonly onRefund: OnRefundPolicy;
  readonly noPurchaseRoute: boolean;
  readonly currency: string;
  readonly version: number;
  readonly activatedAt: string | null;
  readonly endedAt: string | null;
  readonly endedReason: CampaignEndReason | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ScheduleInput {
  readonly startsAt: string;
  readonly endsAt?: string | null | undefined;
  readonly timezone?: string | undefined;
  readonly activeDays?: readonly number[] | undefined;
  readonly activeHours?: ActiveHoursDto | null | undefined;
}

export interface CampaignSettingsInput {
  readonly name?: string | undefined;
  readonly description?: string | null | undefined;
  readonly terms?: string | null | undefined;
  readonly jurisdiction?: string | undefined;
  readonly schedule?: ScheduleInput | undefined;
  readonly budget?: MoneyJson | null | undefined;
  readonly issuanceCap?: number | null | undefined;
  readonly perCustomerLimit?: number | null | undefined;
  readonly perDayLimit?: number | null | undefined;
  readonly eligibility?: Partial<EligibilityDto> | undefined;
  readonly stacking?: StackingMode | undefined;
  readonly priority?: number | undefined;
  readonly rules?: unknown;
  readonly accountingTreatment?: AccountingTreatment | undefined;
  readonly onRefund?: OnRefundPolicy | undefined;
  readonly noPurchaseRoute?: boolean | undefined;
}

export interface CreateCampaignInput {
  readonly templateKey?: TemplateKey | undefined;
  readonly settings: CampaignSettingsInput & { readonly name: string; readonly schedule: ScheduleInput };
}

export interface UpdateCampaignInput {
  readonly campaignId: string;
  readonly expectedVersion: number;
  readonly settings: CampaignSettingsInput;
}

export interface CampaignRefInput {
  readonly campaignId: string;
}

export interface CampaignTransitionInput {
  readonly campaignId: string;
  readonly expectedVersion: number;
}

export interface ListCampaignsInput extends PageInput {
  readonly status?: CampaignStatus | undefined;
  readonly search?: string | undefined;
}

export interface TemplateDto {
  readonly key: TemplateKey;
  readonly name: string;
  readonly description: string;
  readonly rules: unknown;
  readonly defaults: {
    readonly stacking: StackingMode;
    readonly priority: number;
    readonly perCustomerLimit: number | null;
    readonly durationDays: number | null;
  };
}

export interface RuleIssueDto {
  readonly path: string;
  readonly message: string;
}

export interface ValidateRulesOutput {
  readonly valid: boolean;
  readonly issues: readonly RuleIssueDto[];
  readonly features: readonly string[];
  readonly stages: readonly ('checkout' | 'post_purchase')[];
}

export interface SimulateCampaignInput {
  readonly campaignId: string;
  readonly days?: number | undefined;
  readonly redemptionRateBasisPoints?: number | undefined;
}

export interface SimulationDto {
  readonly campaignId: string;
  readonly from: string;
  readonly to: string;
  readonly redemptionRateBasisPoints: number;
  readonly purchasesEvaluated: number;
  readonly purchasesMatched: number;
  readonly awards: number;
  readonly vouchers: number;
  readonly voucherValue: MoneyJson;
  readonly drawEntries: number;
  readonly points: number;
  readonly instantWinPlays: number;
  readonly projectedCost: MoneyJson;
  readonly expectedRedemptions: number;
  readonly expectedCost: MoneyJson;
  readonly cappedBy: {
    readonly budget: number;
    readonly issuanceCap: number;
    readonly perCustomer: number;
    readonly perDay: number;
  };
  readonly byRule: Readonly<Record<string, number>>;
  readonly withoutCustomer: number;
  readonly truncated: boolean;
}

// ----------------------------------------------------------------------- vouchers and coupons

export const VOUCHER_STATUSES = [
  'generated',
  'issued',
  'claimed',
  'redeemed',
  'expired',
  'revoked',
] as const;
export type VoucherStatus = (typeof VOUCHER_STATUSES)[number];

export interface VoucherDto {
  readonly id: string;
  readonly organizationId: string;
  readonly campaignId: string;
  readonly code: string;
  readonly codeType: 'single_use' | 'customer_bound';
  readonly status: VoucherStatus;
  readonly customerId: string | null;
  readonly value: MoneyJson | null;
  readonly giftId: string | null;
  readonly tierKey: string | null;
  readonly issuedAt: string | null;
  readonly claimedAt: string | null;
  readonly redeemedAt: string | null;
  readonly expiresAt: string | null;
  readonly revokedAt: string | null;
  readonly revokeReason: string | null;
  readonly sourceInvoiceId: string | null;
  readonly redeemedInvoiceId: string | null;
  readonly redeemedBranchId: string | null;
  readonly version: number;
  readonly createdAt: string;
}

export interface ListVouchersInput extends PageInput {
  readonly campaignId?: string | undefined;
  readonly status?: VoucherStatus | undefined;
  readonly customerId?: string | undefined;
  readonly code?: string | undefined;
}

export interface RevokeVoucherInput {
  readonly voucherId: string;
  readonly expectedVersion: number;
  readonly reason: string;
}

export const COUPON_TYPES = ['single', 'multi', 'customer_bound', 'public'] as const;
export type CouponType = (typeof COUPON_TYPES)[number];

export const COUPON_STATUSES = ['active', 'paused', 'exhausted', 'expired', 'archived'] as const;
export type CouponStatus = (typeof COUPON_STATUSES)[number];

export interface CouponDto {
  readonly id: string;
  readonly organizationId: string;
  readonly campaignId: string;
  readonly code: string;
  readonly type: CouponType;
  readonly maxUses: number | null;
  readonly usedCount: number;
  readonly customerId: string | null;
  readonly hasOwnDiscount: boolean;
  readonly status: CouponStatus;
  readonly expiresAt: string | null;
  readonly version: number;
  readonly createdAt: string;
}

export interface ListCouponsInput extends PageInput {
  readonly campaignId?: string | undefined;
  readonly status?: CouponStatus | undefined;
}

export interface CreateCouponInput {
  readonly campaignId: string;
  readonly code: string;
  readonly type: CouponType;
  readonly maxUses?: number | null | undefined;
  readonly customerId?: string | null | undefined;
  readonly expiresAt?: string | null | undefined;
}

export interface SetCouponStatusInput {
  readonly couponId: string;
  readonly status: 'active' | 'paused' | 'archived';
  readonly expectedVersion: number;
}

export const CODE_JOB_KINDS = ['voucher', 'coupon'] as const;
export type CodeJobKind = (typeof CODE_JOB_KINDS)[number];

export const CODE_JOB_STATUSES = ['queued', 'running', 'completed', 'failed'] as const;
export type CodeJobStatus = (typeof CODE_JOB_STATUSES)[number];

/** Bulk generation limits (`MAX_JOB_CODES`, `MIN_CODE_LENGTH`, `MAX_CODE_LENGTH` in the domain). */
export const CODE_JOB_LIMITS = { maxCount: 100_000, minLength: 8, maxLength: 24 } as const;

export interface StartCodeGenerationInput {
  readonly campaignId: string;
  readonly kind: CodeJobKind;
  readonly count: number;
  readonly prefix?: string | null | undefined;
  readonly length?: number | undefined;
  readonly voucherValue?: MoneyJson | null | undefined;
  readonly giftId?: string | null | undefined;
  readonly tierKey?: string | null | undefined;
  readonly expiresAt?: string | null | undefined;
}

export interface CodeJobDto {
  readonly id: string;
  readonly campaignId: string;
  readonly kind: CodeJobKind;
  readonly count: number;
  readonly generated: number;
  readonly status: CodeJobStatus;
  readonly prefix: string | null;
  readonly length: number;
  readonly fileId: string | null;
  readonly error: string | null;
  readonly createdAt: string;
  readonly completedAt: string | null;
}

export interface CodeJobRefInput {
  readonly jobId: string;
}

// -------------------------------------------------------------------------------------- claims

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

/** Claims scoring at or above this go to manual review (`REVIEW_THRESHOLD`). */
export const REVIEW_THRESHOLD = 60;

export interface RiskFactorDto {
  readonly key: string;
  readonly points: number;
  readonly detail: DescriptionDto;
}

export interface ClaimDto {
  readonly id: string;
  readonly organizationId: string;
  readonly customerId: string;
  readonly campaignId: string | null;
  readonly method: ClaimMethod;
  readonly invoiceId: string | null;
  readonly invoiceNumber: string | null;
  readonly invoiceAmount: MoneyJson | null;
  readonly invoiceDate: string | null;
  readonly fileIds: readonly string[];
  readonly status: ClaimStatus;
  readonly decisionReason: string | null;
  readonly submittedAt: string;
  readonly decidedAt: string | null;
  readonly version: number;
}

export interface ReviewClaimDto extends ClaimDto {
  readonly riskScore: number;
  readonly riskFactors: readonly RiskFactorDto[];
  readonly reviewerId: string | null;
}

export type ReviewClaimInput =
  | {
      readonly claimId: string;
      readonly expectedVersion: number;
      readonly decision: 'approve';
      readonly reason?: string | undefined;
    }
  | {
      readonly claimId: string;
      readonly expectedVersion: number;
      readonly decision: 'reject';
      readonly reason: string;
    };

export type ListClaimsInput = PageInput;
