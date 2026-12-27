import { type ActorContext, type AsyncResult, type MoneyJson } from '@pravah/kernel';

/**
 * What the customer screens read from the rewards module: the wallet (vouchers and coupons from
 * every business), signed voucher QR payloads, claims and the rewards a claim earned.
 */

export const WALLET_KINDS = ['voucher', 'coupon'] as const;
export type WalletKind = (typeof WALLET_KINDS)[number];

/**
 * A wallet item's state as the customer sees it. rewards' voucher machine (generated → issued →
 * claimed → redeemed | expired | revoked) maps issued and claimed to `active`.
 */
export const WALLET_STATES = ['active', 'redeemed', 'expired', 'revoked'] as const;
export type WalletState = (typeof WALLET_STATES)[number];

export interface WalletItem {
  readonly id: string;
  readonly kind: WalletKind;
  readonly state: WalletState;
  readonly organizationId: string;
  readonly businessName: string;
  readonly businessSlug: string;
  /** The headline: "₹200 off", "Free dessert". */
  readonly title: string;
  readonly subtitle: string | null;
  readonly code: string;
  readonly value: MoneyJson | null;
  readonly issuedAt: string;
  readonly expiresAt: string | null;
  readonly redeemedAt: string | null;
  readonly terms: string | null;
  readonly campaignId: string | null;
  readonly giftName: string | null;
}

/** One evaluated condition of the rule that granted a reward ("why did I get this?"). */
export interface ExplanationLine {
  readonly text: string;
  readonly passed: boolean;
}

export interface VoucherDetail extends WalletItem {
  readonly campaignName: string | null;
  readonly explanation: readonly ExplanationLine[];
}

/** The signed payload the business app scans; the client only encodes it as a QR code. */
export interface VoucherQr {
  readonly voucherId: string;
  readonly payload: string;
  readonly code: string;
  readonly expiresAt: string | null;
}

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

export const REWARD_KINDS = [
  'voucher',
  'coupon',
  'draw_entries',
  'points',
  'points_multiplier',
  'instant_win_play',
  'tier_upgrade',
  'discount',
  'free_item',
  'free_delivery',
] as const;
export type RewardKind = (typeof REWARD_KINDS)[number];

export const INSTANT_WIN_GAMES = ['scratch_card', 'spin_wheel'] as const;
export type InstantWinGame = (typeof INSTANT_WIN_GAMES)[number];

/** A reward a claim (or purchase) granted, with the ids the result sheet links to. */
export interface GrantedReward {
  readonly id: string;
  readonly kind: RewardKind;
  /** Server-written summary ("₹200 voucher", "2 draw entries"). */
  readonly title: string;
  readonly voucherId: string | null;
  readonly drawId: string | null;
  readonly points: number | null;
  readonly playId: string | null;
  readonly game: InstantWinGame | null;
}

export interface ClaimSummary {
  readonly id: string;
  readonly organizationId: string;
  readonly businessName: string;
  readonly method: ClaimMethod;
  readonly status: ClaimStatus;
  readonly invoiceNumber: string | null;
  readonly amount: MoneyJson | null;
  readonly invoiceDate: string | null;
  readonly submittedAt: string;
  readonly decidedAt: string | null;
  /** Always present on a rejection (SPEC: a rejection always shows its reason). */
  readonly rejectionReason: string | null;
}

export interface ClaimStatusChange {
  readonly status: ClaimStatus;
  readonly at: string;
}

export interface ClaimDetail extends ClaimSummary {
  readonly rewards: readonly GrantedReward[];
  readonly history: readonly ClaimStatusChange[];
  readonly evidenceCount: number;
}

export interface ClaimByInvoiceNumberInput {
  readonly organizationId: string;
  readonly invoiceNumber: string;
  readonly amount: MoneyJson;
  /** `YYYY-MM-DD`. */
  readonly invoiceDate: string;
}

/** Rewards use cases for the signed-in customer. */
export interface RewardsSource {
  getWallet(input: Record<string, never>, ctx: ActorContext): AsyncResult<readonly WalletItem[]>;
  getVoucher(input: { readonly voucherId: string }, ctx: ActorContext): AsyncResult<VoucherDetail>;
  getVoucherQr(input: { readonly voucherId: string }, ctx: ActorContext): AsyncResult<VoucherQr>;
  listMyClaims(input: Record<string, never>, ctx: ActorContext): AsyncResult<readonly ClaimSummary[]>;
  getClaim(input: { readonly claimId: string }, ctx: ActorContext): AsyncResult<ClaimDetail>;
  /** `token` is the raw invoice QR token; the server verifies its signature. */
  submitClaimByQr(input: { readonly token: string }, ctx: ActorContext): AsyncResult<ClaimDetail>;
  submitClaimByInvoiceNumber(
    input: ClaimByInvoiceNumberInput,
    ctx: ActorContext,
  ): AsyncResult<ClaimDetail>;
}
