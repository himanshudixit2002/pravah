import { Money } from '@pravah/kernel';
import { addDaysToInstant } from './dates';
import { type VendorId } from './types';
import { daysOverdue, isOpen, outstandingOf, type VendorBillProps } from './vendor-bill';

/** Aging by days past due: not yet due, 1-30, 31-60, 61-90, over 90. */
export const AGING_BUCKETS = [
  'current',
  'days_1_30',
  'days_31_60',
  'days_61_90',
  'days_over_90',
] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function agingBucketOf(bill: VendorBillProps, asOf: Date): AgingBucket {
  if (bill.dueAt === null || bill.dueAt >= asOf) return 'current';
  const days = daysOverdue(bill, asOf);
  if (days <= 30) return 'days_1_30';
  if (days <= 60) return 'days_31_60';
  if (days <= 90) return 'days_61_90';
  return 'days_over_90';
}

export interface VendorPayables {
  readonly vendorId: VendorId;
  readonly vendorName: string;
  readonly billCount: number;
  readonly outstanding: Money;
  readonly overdue: Money;
}

export interface PayablesSummary {
  readonly asOf: Date;
  readonly currency: string;
  readonly openBillCount: number;
  readonly overdueBillCount: number;
  readonly outstanding: Money;
  readonly overdue: Money;
  /** Not yet due but due within `dueSoonDays`. */
  readonly dueSoon: Money;
  readonly dueSoonDays: number;
  readonly aging: Readonly<Record<AgingBucket, Money>>;
  /** Largest outstanding first (then vendor name, id), at most `topVendors`. */
  readonly vendors: readonly VendorPayables[];
}

/**
 * The payables dashboard and aging report over open bills (recorded or partly paid, something
 * outstanding). `purchasing_payables_summary` computes the same figures in SQL.
 */
export function summarizePayables(input: {
  readonly bills: readonly VendorBillProps[];
  readonly vendorNames: ReadonlyMap<string, string>;
  readonly asOf: Date;
  readonly currency: string;
  readonly dueSoonDays: number;
  readonly topVendors: number;
}): PayablesSummary {
  const zero = Money.zero(input.currency);
  const aging: Record<AgingBucket, Money> = {
    current: zero,
    days_1_30: zero,
    days_31_60: zero,
    days_61_90: zero,
    days_over_90: zero,
  };
  const horizon = addDaysToInstant(input.asOf, input.dueSoonDays);
  const perVendor = new Map<string, { billCount: number; outstanding: Money; overdue: Money }>();
  let outstanding = zero;
  let overdue = zero;
  let dueSoon = zero;
  let openBillCount = 0;
  let overdueBillCount = 0;
  for (const bill of input.bills) {
    if (!isOpen(bill) || bill.currency !== input.currency) continue;
    const owed = outstandingOf(bill);
    const bucket = agingBucketOf(bill, input.asOf);
    const late = bucket !== 'current';
    openBillCount += 1;
    outstanding = outstanding.add(owed);
    aging[bucket] = aging[bucket].add(owed);
    if (late) {
      overdueBillCount += 1;
      overdue = overdue.add(owed);
    } else if (bill.dueAt !== null && bill.dueAt < horizon) {
      dueSoon = dueSoon.add(owed);
    }
    const vendor = perVendor.get(bill.vendorId) ?? {
      billCount: 0,
      outstanding: zero,
      overdue: zero,
    };
    perVendor.set(bill.vendorId, {
      billCount: vendor.billCount + 1,
      outstanding: vendor.outstanding.add(owed),
      overdue: late ? vendor.overdue.add(owed) : vendor.overdue,
    });
  }
  const vendors = [...perVendor.entries()]
    .map(([vendorId, v]) => ({
      vendorId: vendorId as VendorId,
      vendorName: input.vendorNames.get(vendorId) ?? '',
      ...v,
    }))
    .sort(
      (a, b) =>
        b.outstanding.compare(a.outstanding) ||
        compareText(a.vendorName, b.vendorName) ||
        compareText(a.vendorId, b.vendorId),
    )
    .slice(0, input.topVendors);
  return {
    asOf: input.asOf,
    currency: input.currency,
    openBillCount,
    overdueBillCount,
    outstanding,
    overdue,
    dueSoon,
    dueSoonDays: input.dueSoonDays,
    aging,
    vendors,
  };
}
