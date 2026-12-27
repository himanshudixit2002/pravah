import {
  type AsyncResult,
  type CustomerId,
  type Money,
  type OrganizationId,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import { type CampaignAnalytics } from './campaign/analytics';
import { type Award, type GrantOutcome, type TraceRecord } from './campaign/award';
import { type Campaign, type CampaignTransition } from './campaign/campaign';
import { type ClaimDecision, type ClaimProps } from './claim';
import { type CodeJobProps } from './code-job';
import { type CouponProps } from './coupon';
import { type ImportedSaleProps } from './imported-sale';
import { type JsonObject } from './json';
import { type PriorPurchaseFacts, type PurchaseRecord } from './purchase';
import { type ReservationProps } from './reservation';
import { type LineFact } from './rules/types';
import {
  type AccountingTreatment,
  type CampaignId,
  type CampaignStatus,
  type ClaimId,
  type CodeJobId,
  type CouponId,
  type CouponStatus,
  type GrantSourceType,
  type ImportedSaleId,
  type ReservationId,
  type RewardGrantId,
  type RewardType,
  type TraceId,
  type VelocityScope,
  type VoucherId,
  type VoucherStatus,
} from './types';
import { type VelocityLimits } from './velocity';
import { type VoucherProps, type VoucherTransition } from './voucher';
import { type WalletEntry } from './wallet';

/**
 * Who writes, for which request, at what time. Adapters stamp it on rows and events: the in-memory
 * adapters publish events with it; the SQL functions use `auth.uid()` and the correlation id.
 */
export interface WriteMeta {
  readonly actorId: UserId | null;
  readonly correlationId: string;
  readonly at: Date;
}

// ---------------------------------------------------------------------------------------------
// Campaigns and awards
// ---------------------------------------------------------------------------------------------

export interface CampaignFilter {
  readonly status?: CampaignStatus | undefined;
  readonly search?: string | undefined;
}

export interface CampaignRepository {
  insert(campaign: Campaign, meta: WriteMeta): AsyncResult<Campaign>;
  /** Settings edit; `CONFLICT` when the stored version moved. */
  update(campaign: Campaign, expectedVersion: number, meta: WriteMeta): AsyncResult<Campaign>;
  findById(organizationId: OrganizationId, id: CampaignId): AsyncResult<Campaign | null>;
  list(organizationId: OrganizationId, filter: CampaignFilter, page: PageRequest): AsyncResult<Page<Campaign>>;
  /** Active campaigns of one organization (evaluation). */
  listActive(organizationId: OrganizationId): AsyncResult<readonly Campaign[]>;
  /** Campaigns of every organization that may have an automatic transition due (worker). */
  listDue(now: Date, limit: number): AsyncResult<readonly Campaign[]>;
  /**
   * Applies a status transition atomically: re-checks the version and the state machine, enforces the
   * plan's `active_campaigns` limit for slot-taking events (SQL: `billing_entitlements` under a
   * per-organization lock), and appends the transition's events (ADR-0051).
   */
  transition(
    campaign: Campaign,
    transition: CampaignTransition,
    expectedVersion: number,
    meta: WriteMeta,
  ): AsyncResult<Campaign>;
  /** Campaigns holding a plan slot (scheduled or active), optionally excluding one. */
  countSlotHolders(organizationId: OrganizationId, excludeId: CampaignId | null): AsyncResult<number>;
  analytics(organizationId: OrganizationId, campaignId: CampaignId): AsyncResult<CampaignAnalytics>;
}

/** A stored reward grant (one per award item). */
export interface GrantRecord {
  readonly id: RewardGrantId;
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  readonly customerId: CustomerId;
  readonly ruleId: string;
  readonly rewardType: RewardType;
  readonly position: number;
  readonly awardKey: string;
  readonly sourceType: GrantSourceType;
  readonly sourceId: string | null;
  readonly sourceInvoiceId: string | null;
  readonly voucherId: VoucherId | null;
  readonly payload: JsonObject;
  readonly traceId: TraceId;
  readonly newCustomer: boolean;
  /** Set once by clawback, so a redelivered void or refund never releases the same award twice. */
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
}

export interface AwardRepository {
  /**
   * `rewards_grant`: under the campaign row lock, re-checks status, budget, issuance cap, per-customer
   * and per-day limits; mints vouchers (unique codes, regenerated on collision), stores grants, counters
   * and the trace, and appends `RewardGranted`/`VoucherIssued`. A second award for the same
   * `(campaign, awardKey)` returns `duplicate` with the first grants.
   */
  grant(award: Award, meta: WriteMeta): AsyncResult<GrantOutcome>;
  /** Null organization: the caller's RLS scope decides (customers read their own grants). */
  findGrant(organizationId: OrganizationId | null, grantId: RewardGrantId): AsyncResult<GrantRecord | null>;
}

/** The trace store: every award's trace is written by `grant`; claims also log evaluations without awards. */
export interface RuleEvaluationLog {
  record(trace: TraceRecord): AsyncResult<void>;
  find(organizationId: OrganizationId | null, traceId: TraceId): AsyncResult<TraceRecord | null>;
}

// ---------------------------------------------------------------------------------------------
// Vouchers, coupons, redemption
// ---------------------------------------------------------------------------------------------

export interface VoucherFilter {
  readonly campaignId?: CampaignId | undefined;
  readonly status?: VoucherStatus | undefined;
  readonly customerId?: CustomerId | undefined;
  readonly code?: string | undefined;
}

/** A code minted by a bulk job, signed before the insert. */
export interface GeneratedCode {
  readonly id: string;
  readonly code: string;
  readonly qrSignature: string | null;
}

export interface VoucherRepository {
  findById(organizationId: OrganizationId, id: VoucherId): AsyncResult<VoucherProps | null>;
  findByCode(organizationId: OrganizationId, code: string): AsyncResult<VoucherProps | null>;
  list(organizationId: OrganizationId, filter: VoucherFilter, page: PageRequest): AsyncResult<Page<VoucherProps>>;
  transitions(organizationId: OrganizationId, voucherId: VoucherId): AsyncResult<readonly VoucherTransition[]>;
  /** A customer takes a code into their wallet (`rewards_claim_voucher`). */
  claim(organizationId: OrganizationId, voucherId: VoucherId, customerId: CustomerId, meta: WriteMeta): AsyncResult<VoucherProps>;
  /** Expires open vouchers past their expiry; returns how many (worker, `rewards_expire_due`). */
  expireDue(limit: number, meta: WriteMeta): AsyncResult<number>;
  /** Announces customer-bound vouchers expiring within `withinMs`, once each (worker). */
  remindExpiring(withinMs: number, limit: number, meta: WriteMeta): AsyncResult<number>;
  /** Inserts a job's codes, skipping collisions; returns the codes actually stored. */
  insertGenerated(job: CodeJobProps, codes: readonly GeneratedCode[], meta: WriteMeta): AsyncResult<readonly string[]>;
  listForJob(organizationId: OrganizationId, jobId: CodeJobId): AsyncResult<readonly VoucherProps[]>;
}

export interface CouponFilter {
  readonly campaignId?: CampaignId | undefined;
  readonly status?: CouponStatus | undefined;
}

export interface CouponRepository {
  /** `CODE_TAKEN` when the code exists (as a coupon or a voucher) in the organization. */
  insert(coupon: CouponProps, meta: WriteMeta): AsyncResult<CouponProps>;
  findById(organizationId: OrganizationId, id: CouponId): AsyncResult<CouponProps | null>;
  findByCode(organizationId: OrganizationId, code: string): AsyncResult<CouponProps | null>;
  list(organizationId: OrganizationId, filter: CouponFilter, page: PageRequest): AsyncResult<Page<CouponProps>>;
  setStatus(coupon: CouponProps, expectedVersion: number, meta: WriteMeta): AsyncResult<CouponProps>;
  insertGenerated(job: CodeJobProps, codes: readonly GeneratedCode[], meta: WriteMeta): AsyncResult<readonly string[]>;
  listForJob(organizationId: OrganizationId, jobId: CodeJobId): AsyncResult<readonly CouponProps[]>;
}

export interface RedeemVoucherCommand {
  readonly organizationId: OrganizationId;
  readonly voucherId: VoucherId;
  readonly customerId: CustomerId | null;
  readonly invoiceId: string | null;
  readonly branchId: string | null;
  readonly idempotencyKey: string;
}

export interface RedemptionResult {
  readonly voucher: VoucherProps;
  readonly value: Money;
  readonly treatment: AccountingTreatment;
  /** True when the idempotency key replayed an earlier redemption. */
  readonly replayed: boolean;
}

export interface ReserveCommand {
  readonly reservationId: ReservationId;
  readonly organizationId: OrganizationId;
  readonly kind: 'voucher' | 'coupon';
  readonly voucherId: VoucherId | null;
  readonly couponId: CouponId | null;
  readonly code: string;
  readonly campaignId: CampaignId;
  readonly customerId: CustomerId | null;
  /** The invoice the checkout is building. */
  readonly invoiceId: string;
  readonly idempotencyKey: string;
  readonly branchId: string | null;
  readonly discount: Money | null;
  readonly treatment: AccountingTreatment;
  readonly expiresAt: Date;
}

/** Live holds and usage counts that validation needs (read side of the redemption tables). */
export interface CodeUsage {
  readonly heldByOther: ReservationId | null;
  readonly activeHolds: number;
  readonly customerUses: number;
  readonly dayUses: number;
}

export interface RedemptionRepository {
  /** `rewards_redeem`: row lock, status and expiry, idempotency key, `VoucherRedeemed`. */
  redeemVoucher(command: RedeemVoucherCommand, meta: WriteMeta): AsyncResult<RedemptionResult>;
  /**
   * `rewards_apply_coupon` / `rewards_reserve_voucher`: re-checks every limit under row locks and holds
   * the code for the invoice; the same idempotency key returns the first hold.
   */
  reserve(command: ReserveCommand, meta: WriteMeta): AsyncResult<ReservationProps>;
  release(organizationId: OrganizationId, reservationId: ReservationId, meta: WriteMeta): AsyncResult<ReservationProps>;
  /**
   * `rewards_finalize_redemptions`: consumes every hold of an issued invoice (vouchers redeemed, coupon
   * uses recorded, `VoucherRedeemed` / `CouponRedeemed`); idempotent.
   */
  finalize(organizationId: OrganizationId, invoiceId: string, meta: WriteMeta): AsyncResult<readonly ReservationProps[]>;
  findReservation(organizationId: OrganizationId, id: ReservationId): AsyncResult<ReservationProps | null>;
  usage(
    organizationId: OrganizationId,
    target: { readonly kind: 'voucher' | 'coupon'; readonly id: string; readonly campaignId: CampaignId },
    customerId: CustomerId | null,
    invoiceId: string | null,
    day: string,
    now: Date,
  ): AsyncResult<CodeUsage>;
}

/** Clawback of everything an invoice earned (`rewards_revoke_for_source`). */
export interface ClawbackOutcome {
  readonly revokedVouchers: number;
  readonly revokedRewards: number;
  readonly flagged: readonly { readonly grantId: string; readonly campaignId: string; readonly customerId: string }[];
}

export interface ClawbackRepository {
  revokeForSource(
    organizationId: OrganizationId,
    sourceInvoiceId: string,
    reason: 'invoice_voided' | 'refund',
    meta: WriteMeta,
  ): AsyncResult<ClawbackOutcome>;
}

// ---------------------------------------------------------------------------------------------
// Claims and anti-fraud
// ---------------------------------------------------------------------------------------------

export type ClaimDecisionInput =
  | ClaimDecision
  | { readonly decision: 'auto_match'; readonly importedSaleId: ImportedSaleId | null };

export interface ClaimRepository {
  /**
   * `rewards_submit_claim`: refuses a live duplicate (same purchase and campaign), counts velocity and
   * enforces the hard limits atomically, stores the claim and appends `ClaimSubmitted` (plus
   * `ClaimApproved` for an auto-matched claim).
   */
  submit(claim: ClaimProps, limits: VelocityLimits, meta: WriteMeta): AsyncResult<ClaimProps>;
  /** `rewards_decide_claim`: approve, reject (reason) or auto-match; `CONFLICT` on a stale version. */
  decide(
    organizationId: OrganizationId,
    claimId: ClaimId,
    decision: ClaimDecisionInput,
    expectedVersion: number | null,
    meta: WriteMeta,
  ): AsyncResult<ClaimProps>;
  findById(organizationId: OrganizationId | null, id: ClaimId): AsyncResult<ClaimProps | null>;
  /** The same purchase claimed by another customer before (any status). */
  fingerprintSeenElsewhere(organizationId: OrganizationId, fingerprint: string, customerId: CustomerId): AsyncResult<boolean>;
  listQueue(organizationId: OrganizationId, page: PageRequest): AsyncResult<Page<ClaimProps>>;
  listForUser(userId: UserId, page: PageRequest): AsyncResult<Page<ClaimProps>>;
  /** Pending low-risk external claims whose fingerprint matches an unmatched imported sale. */
  matchableAgainstImports(
    organizationId: OrganizationId,
  ): AsyncResult<readonly { readonly claim: ClaimProps; readonly importedSaleId: ImportedSaleId }[]>;
}

/**
 * ADR-0075: folds the losers' per-customer rows into the survivor's on `CustomerMerged`
 * (`rewards_merge_customers`): campaign counters summed, plain references repointed. Idempotent.
 */
export interface CustomerMergeFolder {
  fold(
    organizationId: OrganizationId,
    survivorId: CustomerId,
    loserIds: readonly CustomerId[],
    meta: WriteMeta,
  ): AsyncResult<{ readonly countersFolded: number; readonly rowsRepointed: number }>;
}

export interface VelocityCounter {
  /** Counts one hit and returns the last-day total including it. */
  hit(scope: VelocityScope, key: string, at: Date): AsyncResult<number>;
  /** Hits in the last `buckets` hourly buckets (including the current one). */
  count(scope: VelocityScope, key: string, at: Date, buckets: number): AsyncResult<number>;
}

export interface CaptchaOutcome {
  readonly success: boolean;
  readonly errorCodes: readonly string[];
}

/** CAPTCHA on public claim forms (Cloudflare Turnstile in production, a mock locally). */
export interface CaptchaVerifier {
  verify(token: string, remoteIp: string | null): AsyncResult<CaptchaOutcome>;
}

export type BlocklistKind = 'phone' | 'email' | 'device' | 'ip' | 'user';

/** Structurally the platform-admin `BlocklistLookup` port (its adapters plug in unchanged). */
export interface FraudBlocklist {
  match(candidates: readonly { readonly kind: BlocklistKind; readonly value: string }[]): AsyncResult<
    readonly { readonly entryId: string; readonly kind: string; readonly value: string; readonly reason: string }[]
  >;
}

export interface RiskSignalInput {
  readonly organizationId: OrganizationId | null;
  readonly kind: 'claim' | 'redemption' | 'referral' | 'login';
  readonly subjectType: string;
  readonly subjectId: string;
  readonly customerId?: CustomerId | null | undefined;
  readonly score: number;
  readonly details?: Readonly<Record<string, unknown>> | undefined;
  readonly source: string;
  readonly dedupeKey?: string | null | undefined;
}

/** Structurally the platform-admin `RiskSignalSink` port. */
export interface RiskSignalReporter {
  record(signal: RiskSignalInput): AsyncResult<unknown>;
}

export interface ImportedSalesRepository {
  /** Inserts new rows; rows whose fingerprint exists are counted as duplicates. */
  upsert(rows: readonly ImportedSaleProps[], meta: WriteMeta): AsyncResult<{ readonly inserted: number; readonly duplicates: number }>;
  findByFingerprint(organizationId: OrganizationId, fingerprint: string): AsyncResult<ImportedSaleProps | null>;
}

export interface BulkCodeJobRepository {
  insert(job: CodeJobProps, meta: WriteMeta): AsyncResult<CodeJobProps>;
  findById(organizationId: OrganizationId, id: CodeJobId): AsyncResult<CodeJobProps | null>;
  save(job: CodeJobProps, meta: WriteMeta): AsyncResult<CodeJobProps>;
  /** Queued or running jobs of every organization (worker). */
  listRunnable(limit: number): AsyncResult<readonly CodeJobProps[]>;
}

// ---------------------------------------------------------------------------------------------
// Purchases (ledger, history) and the other modules
// ---------------------------------------------------------------------------------------------

export interface PurchaseLedger {
  /** Records a purchase once (by invoice id); false when it was already recorded. */
  record(purchase: PurchaseRecord): AsyncResult<boolean>;
  addPaymentMethod(organizationId: OrganizationId, invoiceId: string, method: string): AsyncResult<void>;
  markVoid(organizationId: OrganizationId, invoiceId: string): AsyncResult<void>;
  find(organizationId: OrganizationId, invoiceId: string): AsyncResult<PurchaseRecord | null>;
  priorFacts(
    organizationId: OrganizationId,
    customerId: CustomerId,
    before: { readonly issuedAt: Date; readonly invoiceId: string },
    currency: string,
  ): AsyncResult<PriorPurchaseFacts>;
}

export interface HistoricalPurchase {
  readonly purchase: PurchaseRecord;
  readonly prior: PriorPurchaseFacts | null;
}

/** Simulation input: purchases in `[from, to)`, chronological, each with its history at the time. */
export interface InvoiceHistorySource {
  history(organizationId: OrganizationId, from: Date, to: Date, limit: number): AsyncResult<readonly HistoricalPurchase[]>;
}

/** An invoice as rewards needs it (from `@pravah/sales`). */
export interface InvoiceSnapshot {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly number: string;
  readonly customerId: CustomerId | null;
  readonly branchId: string | null;
  readonly issuedAt: Date;
  readonly voided: boolean;
  readonly grandTotal: Money;
  readonly fingerprint: string;
  readonly lines: readonly LineFact[];
  readonly paymentMethods: readonly string[];
}

export interface InvoiceLookup {
  byId(organizationId: OrganizationId, invoiceId: string): AsyncResult<InvoiceSnapshot | null>;
  byNumber(organizationId: OrganizationId, invoiceNumber: string): AsyncResult<InvoiceSnapshot | null>;
}

/** Verifies the signed invoice QR (sales' `QrSigner`). */
export interface InvoiceQrVerifier {
  verify(payload: string): AsyncResult<{ readonly organizationId: OrganizationId; readonly invoiceId: string } | null>;
}

/** The sales invoice fingerprint algorithm, so claims and imports dedupe against real invoices. */
export interface InvoiceFingerprinter {
  fingerprint(input: {
    readonly organizationId: OrganizationId;
    readonly invoiceNumber: string;
    readonly grandTotal: Money;
    /** `YYYY-MM-DD` in the organization's timezone. */
    readonly issuedOn: string;
  }): Promise<string>;
}

/** Signs and verifies voucher QR payloads (HMAC with a server secret). */
export interface VoucherQrSigner {
  sign(message: string): Promise<string>;
  verify(message: string, signature: string): Promise<boolean>;
}

/** What rewards asks the customers module about a customer (segments, birthday, link). */
export interface CustomerProfileFacts {
  readonly customerId: CustomerId;
  readonly segmentIds: readonly string[];
  readonly segmentKeys: readonly string[];
  readonly birthday: string | null;
  readonly linkedUserId: string | null;
}

export interface CustomerFactsSource {
  forCustomer(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<CustomerProfileFacts | null>;
}

/** The claimant's customer record at a business (a verified link; see the customers module). */
export interface ClaimantResolver {
  customerFor(organizationId: OrganizationId, userId: UserId): AsyncResult<CustomerId | null>;
}

/** Claim uploads (files module): user-owned `claim_upload` files addressed to the business. */
export interface ClaimEvidenceFiles {
  verify(organizationId: OrganizationId, userId: UserId, fileIds: readonly string[]): AsyncResult<void>;
  attach(fileIds: readonly string[], claimId: ClaimId): AsyncResult<void>;
}

/** Stores a bulk-code CSV (files module, `export` purpose) and returns the file id. */
export interface CodeExportStore {
  store(organizationId: OrganizationId, jobId: CodeJobId, fileName: string, csv: string): AsyncResult<string>;
}

/** Details read from an uploaded invoice image or PDF. */
export interface OcrInvoiceDetails {
  readonly invoiceNumber: string | null;
  readonly amount: Money | null;
  /** `YYYY-MM-DD`. */
  readonly invoiceDate: string | null;
  /** 0-100. */
  readonly confidence: number;
}

/**
 * OCR for uploaded receipts and invoices (SPEC "designed now, built later"): would pre-fill the
 * external-claim form from the upload. `MockInvoiceOcr` extracts nothing, so customers type the details.
 * TODO(later-ocr): implement a provider adapter (for example a vision API) and call it from the claim form.
 */
export interface InvoiceOcr {
  extract(fileId: string): AsyncResult<OcrInvoiceDetails | null>;
}

/** The customer's wallet across businesses (`rewards_my_wallet`). */
export interface WalletReadModel {
  listForUser(userId: UserId): AsyncResult<readonly WalletEntry[]>;
  findVoucherForUser(userId: UserId, voucherId: VoucherId): AsyncResult<VoucherProps | null>;
}
