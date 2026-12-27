import { Money, type DomainError } from '@pravah/kernel';
import { type CampaignProps } from './campaign/campaign';
import { checkMoment } from './campaign/schedule';
import { stackingVerdict, type StackingCandidate } from './campaign/stacking';
import { type CouponProps } from './coupon';
import { RewardsErrors } from './errors';
import { type ConditionTrace, type EvaluationResult } from './rules/types';
import { type AccountingTreatment, type ReservationId } from './types';
import { isPastExpiry, type VoucherProps } from './voucher';

/**
 * Why a code cannot be used. The first nine are the brief's contract for `ValidateCode`; the rest
 * cover holds, revocation, usage limits, budget and route checks.
 */
export const REDEMPTION_REASONS = [
  'CODE_NOT_FOUND',
  'EXPIRED',
  'ALREADY_REDEEMED',
  'NOT_FOR_CUSTOMER',
  'CAMPAIGN_INACTIVE',
  'MIN_SPEND_NOT_MET',
  'BRANCH_NOT_ELIGIBLE',
  'STACKING_NOT_ALLOWED',
  'DAILY_LIMIT_REACHED',
  'CODE_RESERVED',
  'REVOKED',
  'USAGE_LIMIT_REACHED',
  'PER_CUSTOMER_LIMIT_REACHED',
  'BUDGET_EXHAUSTED',
  'NOT_APPLICABLE',
  'CUSTOMER_REQUIRED',
  'ROUTE_MISMATCH',
] as const;
export type RedemptionReason = (typeof REDEMPTION_REASONS)[number];

/**
 * `cart`: applied in a checkout before the invoice is issued, as a price reduction (`discount_allowed`)
 * or as a tender for the full-price bill (`promotional_expense`); `after_billing`: tendered against an
 * invoice that was already issued.
 */
export const REDEMPTION_ROUTES = ['cart', 'after_billing'] as const;
export type RedemptionRoute = (typeof REDEMPTION_ROUTES)[number];

/**
 * ADR-0012 / ADR-0101: the campaign's treatment decides how its vouchers are booked. A discount must be
 * agreed before supply (it reduces the taxable value), so a `discount_allowed` voucher can only be used
 * in a checkout; a `promotional_expense` voucher is a tender and works in a checkout or after billing.
 */
export function allowedRoutes(treatment: AccountingTreatment): readonly RedemptionRoute[] {
  return treatment === 'discount_allowed' ? ['cart'] : ['cart', 'after_billing'];
}

export interface UseVerdict {
  readonly usable: boolean;
  readonly reasons: readonly RedemptionReason[];
  /** What comes off the bill (cart route); the voucher value (after billing); null for gift-only. */
  readonly discount: Money | null;
  readonly treatment: AccountingTreatment;
}

/** A reward already applied to the same cart (for stacking checks). */
export type AppliedReward = StackingCandidate;

export interface VoucherUseInput {
  readonly voucher: VoucherProps;
  readonly campaign: CampaignProps;
  readonly now: Date;
  /** The customer at the counter or checkout, when known (a QR or a typed code also proves possession). */
  readonly customerId: string | null;
  readonly branchId: string | null;
  readonly route: RedemptionRoute;
  /** Another checkout's live hold on this voucher (not the caller's own). */
  readonly heldByOther: ReservationId | null;
  readonly applied: readonly AppliedReward[];
  /** Cart total (cart route): neither a discount nor a tender ever exceeds it. */
  readonly billTotal: Money | null;
}

function stackingBlocked(applied: readonly AppliedReward[], campaign: CampaignProps): boolean {
  const others = applied.filter((a) => a.campaignId !== campaign.id);
  return !stackingVerdict(others, {
    campaignId: campaign.id,
    stacking: campaign.stacking,
    priority: campaign.priority,
  }).allowed;
}

function branchBlocked(campaign: CampaignProps, branchId: string | null): boolean {
  const branches = campaign.eligibility.branchIds;
  return branches.length > 0 && (branchId === null || !branches.includes(branchId));
}

/**
 * Whether a voucher can be redeemed. Vouchers stay valid after their campaign ends (customers were
 * promised them) until their own expiry; the campaign decides only branch, stacking and route.
 */
export function checkVoucherUse(input: VoucherUseInput): UseVerdict {
  const { voucher, campaign } = input;
  const reasons: RedemptionReason[] = [];
  if (voucher.status === 'redeemed') reasons.push('ALREADY_REDEEMED');
  else if (voucher.status === 'revoked') reasons.push('REVOKED');
  else if (voucher.status === 'expired' || isPastExpiry(voucher, input.now)) reasons.push('EXPIRED');
  if (voucher.customerId !== null && input.customerId !== null && voucher.customerId !== input.customerId) {
    reasons.push('NOT_FOR_CUSTOMER');
  }
  if (branchBlocked(campaign, input.branchId)) reasons.push('BRANCH_NOT_ELIGIBLE');
  if (!allowedRoutes(campaign.accountingTreatment).includes(input.route)) reasons.push('ROUTE_MISMATCH');
  if (input.heldByOther !== null) reasons.push('CODE_RESERVED');
  if (input.route === 'cart' && stackingBlocked(input.applied, campaign)) reasons.push('STACKING_NOT_ALLOWED');
  let discount: Money | null = voucher.value;
  if (discount !== null && input.route === 'cart' && input.billTotal !== null) {
    discount = Money.min(discount, input.billTotal);
    if (!discount.isPositive()) reasons.push('NOT_APPLICABLE');
  }
  return { usable: reasons.length === 0, reasons, discount, treatment: campaign.accountingTreatment };
}

export interface CouponUseInput {
  readonly coupon: CouponProps;
  readonly campaign: CampaignProps;
  readonly now: Date;
  readonly customerId: string | null;
  readonly branchId: string | null;
  /** Live holds on this coupon by other checkouts. */
  readonly activeHolds: number;
  /** This customer's uses of the campaign (redemptions and live holds). */
  readonly customerUses: number;
  /** The campaign's awards today (its per-day limit counts coupon uses). */
  readonly dayUses: number;
  readonly applied: readonly AppliedReward[];
  /** The coupon's discount rules evaluated against the cart (checkout stage). */
  readonly evaluation: EvaluationResult;
  readonly billTotal: Money;
}

/** Maps the failed conditions of a coupon evaluation to reasons a cashier understands. */
export function reasonsFromEvaluation(evaluation: EvaluationResult): readonly RedemptionReason[] {
  const failed = new Set<string>();
  const walk = (node: ConditionTrace | null): void => {
    if (node === null) return;
    if (node.node === 'leaf' && !node.passed && node.type !== null) failed.add(node.type);
    node.children.forEach(walk);
  };
  evaluation.trace.rules.forEach((r) => walk(r.condition));
  const reasons: RedemptionReason[] = [];
  if (failed.has('invoice_total') || failed.has('items_total')) reasons.push('MIN_SPEND_NOT_MET');
  if (failed.has('branch')) reasons.push('BRANCH_NOT_ELIGIBLE');
  if (reasons.length === 0) reasons.push('NOT_APPLICABLE');
  return reasons;
}

/** The coupon checks that do not depend on the cart: status, expiry, binding, limits, branch, stacking. */
export function couponUsabilityReasons(
  input: Omit<CouponUseInput, 'evaluation' | 'billTotal'>,
): RedemptionReason[] {
  const { coupon, campaign } = input;
  const reasons: RedemptionReason[] = [];
  if (coupon.status === 'expired' || (coupon.expiresAt !== null && coupon.expiresAt.getTime() <= input.now.getTime())) {
    reasons.push('EXPIRED');
  }
  if (coupon.status === 'paused' || coupon.status === 'archived') reasons.push('CAMPAIGN_INACTIVE');
  if (campaign.status !== 'active' || !checkMoment(campaign.schedule, input.now).active) {
    if (!reasons.includes('CAMPAIGN_INACTIVE')) reasons.push('CAMPAIGN_INACTIVE');
  }
  if (coupon.type === 'customer_bound') {
    if (input.customerId === null) reasons.push('CUSTOMER_REQUIRED');
    else if (coupon.customerId !== input.customerId) reasons.push('NOT_FOR_CUSTOMER');
  }
  if (coupon.status === 'exhausted' || (coupon.maxUses !== null && coupon.usedCount + input.activeHolds >= coupon.maxUses)) {
    reasons.push(input.activeHolds > 0 && coupon.status !== 'exhausted' ? 'CODE_RESERVED' : 'USAGE_LIMIT_REACHED');
  }
  if (campaign.perCustomerLimit !== null) {
    if (input.customerId === null) {
      if (!reasons.includes('CUSTOMER_REQUIRED')) reasons.push('CUSTOMER_REQUIRED');
    } else if (input.customerUses >= campaign.perCustomerLimit) {
      reasons.push('PER_CUSTOMER_LIMIT_REACHED');
    }
  }
  if (campaign.perDayLimit !== null && input.dayUses >= campaign.perDayLimit) reasons.push('DAILY_LIMIT_REACHED');
  if (campaign.issuanceCap !== null && campaign.issuedCount >= campaign.issuanceCap) reasons.push('USAGE_LIMIT_REACHED');
  if (branchBlocked(campaign, input.branchId)) reasons.push('BRANCH_NOT_ELIGIBLE');
  if (stackingBlocked(input.applied, campaign)) reasons.push('STACKING_NOT_ALLOWED');
  return reasons;
}

/** Whether a coupon can be applied to a cart, and the discount it gives (never above the bill). */
export function checkCouponUse(input: CouponUseInput): UseVerdict {
  const { campaign } = input;
  const reasons = couponUsabilityReasons(input);
  let discount = Money.zero(campaign.currency);
  for (const grant of input.evaluation.rewards) {
    if (grant.reward.kind === 'discount') discount = discount.add(grant.reward.amount);
  }
  discount = Money.min(discount, input.billTotal);
  const freeDelivery = input.evaluation.rewards.some((g) => g.reward.kind === 'free_delivery');
  if (!discount.isPositive() && !freeDelivery) {
    for (const r of reasonsFromEvaluation(input.evaluation)) if (!reasons.includes(r)) reasons.push(r);
  }
  if (campaign.budget !== null && campaign.spent.add(discount).greaterThan(campaign.budget)) {
    reasons.push('BUDGET_EXHAUSTED');
  }
  return {
    usable: reasons.length === 0,
    reasons: [...new Set(reasons)],
    discount,
    treatment: 'discount_allowed',
  };
}

/** The error a write (`RedeemVoucher`, a reservation) returns for the first reason. */
export function reasonError(reason: RedemptionReason, details: Readonly<Record<string, unknown>> = {}): DomainError {
  const map: Readonly<Record<RedemptionReason, (d: Readonly<Record<string, unknown>>) => DomainError>> = {
    CODE_NOT_FOUND: (d) => RewardsErrors.CodeNotFound(d),
    EXPIRED: (d) => RewardsErrors.Expired(d),
    ALREADY_REDEEMED: (d) => RewardsErrors.AlreadyRedeemed(d),
    NOT_FOR_CUSTOMER: (d) => RewardsErrors.NotForCustomer(d),
    CAMPAIGN_INACTIVE: (d) => RewardsErrors.CampaignInactive(d),
    MIN_SPEND_NOT_MET: (d) => RewardsErrors.MinSpendNotMet(d),
    BRANCH_NOT_ELIGIBLE: (d) => RewardsErrors.BranchNotEligible(d),
    STACKING_NOT_ALLOWED: (d) => RewardsErrors.StackingNotAllowed(d),
    DAILY_LIMIT_REACHED: (d) => RewardsErrors.DailyLimitReached(d),
    CODE_RESERVED: (d) => RewardsErrors.CodeReserved(d),
    REVOKED: (d) => RewardsErrors.VoucherRevoked(d),
    USAGE_LIMIT_REACHED: (d) => RewardsErrors.UsageLimitReached(d),
    PER_CUSTOMER_LIMIT_REACHED: (d) => RewardsErrors.PerCustomerLimit(d),
    BUDGET_EXHAUSTED: (d) => RewardsErrors.CampaignBudgetExhausted(d),
    NOT_APPLICABLE: (d) => RewardsErrors.NotApplicable(d),
    CUSTOMER_REQUIRED: (d) => RewardsErrors.CustomerRequired(d),
    ROUTE_MISMATCH: (d) => RewardsErrors.RedemptionRouteMismatch(d),
  };
  return map[reason](details);
}
