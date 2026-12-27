import { Money } from '@pravah/kernel';
import { type VoucherStatus } from '../types';

export interface AnalyticsVoucher {
  readonly status: VoucherStatus;
  readonly value: Money | null;
  readonly redeemedBranchId: string | null;
  readonly redeemedInvoiceId: string | null;
}

export interface AnalyticsCouponUse {
  readonly discount: Money;
  readonly invoiceId: string;
  readonly branchId: string | null;
}

export interface AnalyticsInput {
  readonly campaignId: string;
  readonly currency: string;
  readonly vouchers: readonly AnalyticsVoucher[];
  readonly couponUses: readonly AnalyticsCouponUse[];
  readonly approvedClaims: number;
  /** One entry per award: was the customer new (no purchase before)? */
  readonly awards: readonly { readonly newCustomer: boolean }[];
  /** Grand totals of the invoices rewards were redeemed on (from the purchase ledger). */
  readonly invoiceTotals: ReadonlyMap<string, Money>;
}

export interface BranchPerformance {
  readonly branchId: string | null;
  readonly redeemed: number;
  readonly rewardCost: Money;
}

/** SPEC "Campaign analytics" from this module's own tables (reporting keeps richer aggregates). */
export interface CampaignAnalytics {
  readonly campaignId: string;
  readonly awards: number;
  readonly issued: number;
  readonly claimed: number;
  readonly redeemed: number;
  readonly expired: number;
  readonly revoked: number;
  readonly redemptionRateBasisPoints: number;
  readonly rewardCost: Money;
  readonly attributedRevenue: Money;
  /** (revenue − cost) / cost in basis points; null while nothing was spent. */
  readonly roiBasisPoints: number | null;
  readonly newCustomers: number;
  readonly returningCustomers: number;
  readonly byBranch: readonly BranchPerformance[];
  readonly funnel: readonly { readonly stage: 'issued' | 'claimed' | 'redeemed'; readonly count: number }[];
}

export function computeAnalytics(input: AnalyticsInput): CampaignAnalytics {
  const zero = Money.zero(input.currency);
  const issuedVouchers = input.vouchers.filter((v) => v.status !== 'generated');
  const redeemedVouchers = input.vouchers.filter((v) => v.status === 'redeemed');
  let cost = zero;
  const branches = new Map<string, { branchId: string | null; redeemed: number; cost: Money }>();
  const invoices = new Set<string>();
  const addBranch = (branchId: string | null, amount: Money) => {
    const key = branchId ?? '-';
    const entry = branches.get(key) ?? { branchId, redeemed: 0, cost: zero };
    branches.set(key, { branchId, redeemed: entry.redeemed + 1, cost: entry.cost.add(amount) });
  };
  for (const v of redeemedVouchers) {
    const value = v.value ?? zero;
    cost = cost.add(value);
    addBranch(v.redeemedBranchId, value);
    if (v.redeemedInvoiceId !== null) invoices.add(v.redeemedInvoiceId);
  }
  for (const use of input.couponUses) {
    cost = cost.add(use.discount);
    addBranch(use.branchId, use.discount);
    invoices.add(use.invoiceId);
  }
  let revenue = zero;
  for (const id of [...invoices].sort()) revenue = revenue.add(input.invoiceTotals.get(id) ?? zero);
  const redeemed = redeemedVouchers.length + input.couponUses.length;
  const issued = issuedVouchers.length;
  const newCustomers = input.awards.filter((a) => a.newCustomer).length;
  return {
    campaignId: input.campaignId,
    awards: input.awards.length,
    issued,
    claimed: input.approvedClaims,
    redeemed,
    expired: input.vouchers.filter((v) => v.status === 'expired').length,
    revoked: input.vouchers.filter((v) => v.status === 'revoked').length,
    redemptionRateBasisPoints: issued === 0 ? 0 : Math.round((redeemedVouchers.length * 10_000) / issued),
    rewardCost: cost,
    attributedRevenue: revenue,
    roiBasisPoints: cost.isZero()
      ? null
      : Number(((revenue.amount - cost.amount) * 10_000n) / cost.amount),
    newCustomers,
    returningCustomers: input.awards.length - newCustomers,
    byBranch: [...branches.values()]
      .sort((a, b) => ((a.branchId ?? '') < (b.branchId ?? '') ? -1 : 1))
      .map((b) => ({ branchId: b.branchId, redeemed: b.redeemed, rewardCost: b.cost })),
    funnel: [
      { stage: 'issued', count: issued },
      { stage: 'claimed', count: input.approvedClaims },
      { stage: 'redeemed', count: redeemed },
    ],
  };
}
