import { describe, expect, it } from 'vitest';
import { agingBucketOf, summarizePayables } from './payables';
import { FIXTURE_NOW, aRecordedBill, billContent, fixtureId, inr } from './testing/fixtures';
import { type VendorId } from './types';
import { applyPayment, type VendorBillProps } from './vendor-bill';

const DAY = 86_400_000;
const VENDOR_A = fixtureId<'VendorId'>() as VendorId;
const VENDOR_B = fixtureId<'VendorId'>() as VendorId;

function bill(vendorId: VendorId, dueInDays: number | null, units = 1): VendorBillProps {
  return aRecordedBill(
    billContent(vendorId, [{ quantity: units, unitCost: 100 }], {
      dueAt: dueInDays === null ? null : new Date(FIXTURE_NOW.getTime() + dueInDays * DAY),
    }),
    { id: fixtureId<'VendorBillId'>() },
  );
}

describe('aging buckets', () => {
  it('buckets by whole days past due', () => {
    const cases: [number | null, string][] = [
      [null, 'current'],
      [0, 'current'],
      [5, 'current'],
      [-1, 'days_1_30'],
      [-30, 'days_1_30'],
      [-31, 'days_31_60'],
      [-61, 'days_61_90'],
      [-91, 'days_over_90'],
    ];
    for (const [due, bucket] of cases) {
      expect(agingBucketOf(bill(VENDOR_A, due), FIXTURE_NOW)).toBe(bucket);
    }
  });
});

describe('payables summary', () => {
  it('totals open bills by age, due-soon window and vendor', () => {
    const paidPart = applyPayment(bill(VENDOR_A, -40, 2), inr(36), FIXTURE_NOW);
    if (!paidPart.ok) throw new Error('pay');
    const bills = [
      bill(VENDOR_A, 3),
      bill(VENDOR_A, 20),
      paidPart.value,
      bill(VENDOR_B, -5, 5),
      { ...bill(VENDOR_B, -5), status: 'paid' as const },
      { ...bill(VENDOR_B, -5), status: 'draft' as const },
    ];
    const summary = summarizePayables({
      bills,
      vendorNames: new Map([
        [VENDOR_A, 'Alpha Supplies'],
        [VENDOR_B, 'Beta Wholesale'],
      ]),
      asOf: FIXTURE_NOW,
      currency: 'INR',
      dueSoonDays: 7,
      topVendors: 5,
    });
    expect(summary.openBillCount).toBe(4);
    expect(summary.overdueBillCount).toBe(2);
    expect(summary.outstanding.amount).toBe(11_800n + 11_800n + 20_000n + 59_000n);
    expect(summary.overdue.amount).toBe(20_000n + 59_000n);
    expect(summary.dueSoon.amount).toBe(11_800n);
    expect(summary.aging.current.amount).toBe(23_600n);
    expect(summary.aging.days_1_30.amount).toBe(59_000n);
    expect(summary.aging.days_31_60.amount).toBe(20_000n);
    expect(summary.vendors.map((v) => [v.vendorName, v.billCount, v.outstanding.amount])).toEqual([
      ['Beta Wholesale', 1, 59_000n],
      ['Alpha Supplies', 3, 43_600n],
    ]);
    const top1 = summarizePayables({
      bills,
      vendorNames: new Map(),
      asOf: FIXTURE_NOW,
      currency: 'INR',
      dueSoonDays: 7,
      topVendors: 1,
    });
    expect(top1.vendors).toHaveLength(1);
    expect(top1.vendors[0]?.vendorName).toBe('');
  });
});
