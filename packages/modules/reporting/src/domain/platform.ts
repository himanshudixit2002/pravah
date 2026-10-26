import { type Money, type OrganizationId } from '@pravah/kernel';
import { type LocalDate } from './local-date';

/**
 * Platform analytics are kept in one currency: the platform's own. Amounts in other currencies are
 * left out of GMV and payment volume until multi-currency reporting exists.
 */
export const PLATFORM_CURRENCY = 'INR';

/** Additive platform counters for one day (`rm_platform_daily`). */
export interface PlatformDelta {
  readonly day: LocalDate;
  readonly signups: number;
  readonly newOrgs: number;
  readonly campaignsActivated: number;
  readonly vouchersIssued: number;
  readonly vouchersRedeemed: number;
  /** Business collections captured by the gateway, net of refunds. */
  readonly onlinePayments: bigint;
  /** Plan payments to the platform, net of refunds. */
  readonly billingRevenue: bigint;
}

export function platformDelta(
  day: LocalDate,
  parts: Partial<Omit<PlatformDelta, 'day'>>,
): PlatformDelta {
  return {
    day,
    signups: parts.signups ?? 0,
    newOrgs: parts.newOrgs ?? 0,
    campaignsActivated: parts.campaignsActivated ?? 0,
    vouchersIssued: parts.vouchersIssued ?? 0,
    vouchersRedeemed: parts.vouchersRedeemed ?? 0,
    onlinePayments: parts.onlinePayments ?? 0n,
    billingRevenue: parts.billingRevenue ?? 0n,
  };
}

export const SUBSCRIPTION_STATUSES = [
  'trialing',
  'active',
  'past_due',
  'cancelled',
  'expired',
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/**
 * Recurring revenue counts paying subscriptions: active ones and past-due ones still inside their
 * grace period. Trials pay nothing yet; cancelled and expired ones have churned.
 */
export function countsTowardMrr(status: SubscriptionStatus): boolean {
  return status === 'active' || status === 'past_due';
}

export const BILLING_CYCLES = ['month', 'year'] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

/** A plan's price for one organization's billing cycle (from billing-plans). */
export interface PlanPrice {
  readonly planCode: string;
  readonly cycle: BillingCycle;
  readonly amount: Money;
}

/** Yearly plans contribute a twelfth of their price, rounded half up. */
export function monthlyRecurringRevenue(price: PlanPrice): Money {
  return price.cycle === 'month' ? price.amount : price.amount.multiplyRational(1n, 12n, 'HALF_UP');
}

/** What one subscription adds to MRR in minor units; zero when it does not count or is free. */
export function subscriptionMrr(status: SubscriptionStatus, price: PlanPrice | null): bigint {
  if (!countsTowardMrr(status) || price === null) return 0n;
  return monthlyRecurringRevenue(price).amount;
}

/** One organization's latest subscription as projected from `SubscriptionChanged`. */
export interface SubscriptionChange {
  readonly organizationId: OrganizationId;
  readonly planCode: string;
  readonly status: SubscriptionStatus;
  readonly effectiveAt: Date;
  /** Ties on `effectiveAt` are broken by event id so every delivery order converges. */
  readonly eventId: string;
  readonly mrr: bigint;
  readonly currency: string;
}

export function subscriptionSupersedes(
  current: SubscriptionChange | null,
  incoming: SubscriptionChange,
): boolean {
  if (current === null) return true;
  const a = incoming.effectiveAt.getTime();
  const b = current.effectiveAt.getTime();
  return a > b || (a === b && incoming.eventId > current.eventId);
}

/** Total MRR across organizations, platform currency only. */
export function totalMrr(subscriptions: Iterable<SubscriptionChange>): bigint {
  let total = 0n;
  for (const s of subscriptions) if (s.currency === PLATFORM_CURRENCY) total += s.mrr;
  return total;
}
