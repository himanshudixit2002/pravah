import { type ActorContext, type AsyncResult, type MoneyJson } from '@pravah/kernel';

/**
 * What business mode needs from the rewards module: codes at the counter (`ValidateCode`), voucher
 * redemption by scanning the customer's QR (`RedeemVoucher`) and the claims review queue
 * (`ListClaimsQueue`, `ReviewClaim`). Rewards has no public API yet; an adapter over its use cases
 * fills this interface in `data/services.ts` when it does. Values are JSON for the query cache.
 */

/** Rewards' reason vocabulary for a refused code (also in the sales module's `redemption.ts`). */
export const CODE_REJECTIONS = [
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
export type CodeRejection = (typeof CODE_REJECTIONS)[number];

export interface CodeQuoteDto {
  readonly code: string;
  readonly kind: 'coupon' | 'voucher';
  /** What the code is worth on this bill (vouchers: their value). */
  readonly amount: MoneyJson;
  readonly treatment: 'discount_allowed' | 'promotional_expense';
  readonly campaignName: string | null;
  /** Held for this bill until checkout or release; null when the code needs no hold. */
  readonly reservationId: string | null;
  readonly giftName: string | null;
  /** Masked ("Rahul S."), for vouchers bound to a customer. */
  readonly customerName: string | null;
  readonly expiresAt: string | null;
}

export type CodeCheckDto =
  | { readonly valid: true; readonly quote: CodeQuoteDto }
  | {
      readonly valid: false;
      readonly reason: CodeRejection;
      /** The spend a `MIN_SPEND_NOT_MET` code asks for. */
      readonly minimumSpend: MoneyJson | null;
    };

export interface ValidateCodeInput {
  readonly code: string;
  readonly branchId: string;
  readonly customerId: string | null;
  /** The bill before codes, which `MIN_SPEND_NOT_MET` is checked against. */
  readonly billTotal: MoneyJson;
  /** Codes already on the bill, for the stacking rules. */
  readonly appliedCodes: readonly string[];
}

export interface RedemptionDto {
  readonly voucherId: string;
  readonly code: string;
  readonly value: MoneyJson;
  readonly campaignName: string | null;
  readonly giftName: string | null;
  readonly redeemedAt: string;
}

export type RedeemOutcomeDto =
  | { readonly redeemed: true; readonly redemption: RedemptionDto }
  | { readonly redeemed: false; readonly reason: CodeRejection };

export type ClaimMethod = 'qr' | 'invoice_number' | 'external_upload';
export type ClaimStatus = 'submitted' | 'under_review' | 'approved' | 'rejected' | 'auto_matched';

export const CLAIM_REJECTION_REASONS = [
  'invoice_unreadable',
  'invoice_not_found',
  'amount_mismatch',
  'duplicate_claim',
  'outside_campaign',
  'suspected_fraud',
  'other',
] as const;
export type ClaimRejectionReason = (typeof CLAIM_REJECTION_REASONS)[number];

export interface ClaimSummaryDto {
  readonly id: string;
  readonly status: ClaimStatus;
  readonly method: ClaimMethod;
  readonly customerName: string;
  readonly campaignName: string | null;
  readonly invoiceNumber: string | null;
  readonly invoiceAmount: MoneyJson | null;
  readonly invoiceDate: string | null;
  /** 0-100; 60 and above is routed to manual review. */
  readonly riskScore: number;
  readonly submittedAt: string;
}

export interface ClaimEvidenceDto {
  readonly id: string;
  readonly kind: 'image' | 'pdf';
  /** Short-lived signed URL. */
  readonly url: string;
  readonly name: string | null;
}

export interface RiskFactorDto {
  readonly key: string;
  /** Points this factor added to the score. */
  readonly points: number;
}

export interface ClaimDetailDto extends ClaimSummaryDto {
  readonly customerPhoneMasked: string | null;
  readonly evidence: readonly ClaimEvidenceDto[];
  readonly riskFactors: readonly RiskFactorDto[];
  /** A sale the business imported that matches the claimed invoice, when one was found. */
  readonly matchedSale: {
    readonly invoiceNumber: string;
    readonly amount: MoneyJson;
    readonly soldAt: string;
  } | null;
  readonly decisionReason: string | null;
  readonly decidedAt: string | null;
}

export type ClaimDecisionInput =
  | { readonly approve: true }
  | {
      readonly approve: false;
      readonly reason: ClaimRejectionReason;
      readonly note: string | null;
    };

export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}

export interface RewardsGateway {
  validateCode(input: ValidateCodeInput, ctx: ActorContext): AsyncResult<CodeCheckDto>;
  /** Releases a code held for a bill that will not be completed. */
  releaseCode(reservationId: string, ctx: ActorContext): AsyncResult<void>;
  /** The voucher code inside a scanned customer QR (shape only; the server checks the signature). */
  voucherCodeFromQr(scanned: string): string | null;
  /** In-store redemption check before the cashier confirms (`ValidateCode` for this branch). */
  checkVoucher(
    input: { readonly code: string; readonly branchId: string },
    ctx: ActorContext,
  ): AsyncResult<CodeCheckDto>;
  redeemVoucher(
    input: { readonly code: string; readonly branchId: string; readonly idempotencyKey: string },
    ctx: ActorContext,
  ): AsyncResult<RedeemOutcomeDto>;
  listClaimsQueue(
    input: { readonly cursor: string | null },
    ctx: ActorContext,
  ): AsyncResult<Page<ClaimSummaryDto>>;
  getClaim(claimId: string, ctx: ActorContext): AsyncResult<ClaimDetailDto>;
  decideClaim(
    input: { readonly claimId: string; readonly decision: ClaimDecisionInput },
    ctx: ActorContext,
  ): AsyncResult<ClaimDetailDto>;
}

/** The table whose changes refresh the claims queue (Supabase Realtime under RLS). */
export const CLAIMS_TABLE = 'claims';
