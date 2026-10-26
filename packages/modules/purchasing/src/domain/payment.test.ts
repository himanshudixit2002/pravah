import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { allocateOldestFirst, settleBills } from './payment';
import { FIXTURE_NOW, aRecordedBill, billContent, fixtureId, inr, paise } from './testing/fixtures';
import { type VendorId } from './types';
import { outstandingOf, type VendorBillProps } from './vendor-bill';

const VENDOR = fixtureId<'VendorId'>() as VendorId;
const DAY = 86_400_000;

function billDueIn(days: number | null, units: number, number: string): VendorBillProps {
  return aRecordedBill(
    billContent(VENDOR, [{ quantity: units, unitCost: 100 }], {
      dueAt: days === null ? null : new Date(FIXTURE_NOW.getTime() + days * DAY),
    }),
    { id: fixtureId<'VendorBillId'>(), number },
  );
}

describe('allocating a payment oldest due first', () => {
  it('fills the earliest due bills first and splits the last one', () => {
    const late = billDueIn(30, 1, 'BILL/2026-27/0003');
    const early = billDueIn(5, 1, 'BILL/2026-27/0002');
    const undated = billDueIn(null, 1, 'BILL/2026-27/0001');
    const allocated = allocateOldestFirst(inr(200), [late, undated, early]);
    expect(allocated.ok).toBe(true);
    if (!allocated.ok) return;
    expect(allocated.value.map((a) => [a.billId, a.amount.amount])).toEqual([
      [early.id, 11_800n],
      [late.id, 8_200n],
    ]);
  });

  it('refuses more than the total outstanding and non-positive amounts', () => {
    const bills = [billDueIn(1, 1, 'B1'), billDueIn(2, 1, 'B2')];
    const over = allocateOldestFirst(inr(237), bills);
    expect(!over.ok && over.error.code).toBe('PURCHASING_OVERPAYMENT');
    expect(allocateOldestFirst(inr(0), bills).ok).toBe(false);
    expect(
      allocateOldestFirst(inr(1), [{ ...bills[0], status: 'paid' } as VendorBillProps]).ok,
    ).toBe(false);
  });

  it('never allocates more than a bill owes and allocates exactly the amount (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 1, max: 50 }), fc.integer({ min: -30, max: 60 })), {
          minLength: 1,
          maxLength: 12,
        }),
        fc.double({ min: 0.0001, max: 1, noNaN: true }),
        (specs, fraction) => {
          const bills = specs.map(([units, due], i) =>
            billDueIn(due, units, `B${String(i).padStart(3, '0')}`),
          );
          const owed = bills.reduce((acc, b) => acc + outstandingOf(b).amount, 0n);
          const amount = paise(BigInt(Math.max(1, Math.floor(Number(owed) * fraction))));
          const allocated = allocateOldestFirst(amount, bills);
          expect(allocated.ok).toBe(true);
          if (!allocated.ok) return;
          const total = allocated.value.reduce((acc, a) => acc + a.amount.amount, 0n);
          expect(total).toBe(amount.amount);
          for (const a of allocated.value) {
            const bill = bills.find((b) => b.id === a.billId);
            expect(bill !== undefined && a.amount.lessThanOrEqual(outstandingOf(bill))).toBe(true);
            expect(a.amount.isPositive()).toBe(true);
          }
        },
      ),
    );
  });
});

describe('settling bills with allocations', () => {
  it('applies each allocation to its bill', () => {
    const a = billDueIn(1, 1, 'B1');
    const b = billDueIn(2, 2, 'B2');
    const settled = settleBills(
      VENDOR,
      [
        { billId: a.id, amount: inr(118) },
        { billId: b.id, amount: inr(100) },
      ],
      [a, b],
      FIXTURE_NOW,
    );
    expect(settled.ok && settled.value.map((x) => x.status)).toEqual(['paid', 'partially_paid']);
  });

  it('refuses other vendors, unknown and repeated bills, overpayments and empty payments', () => {
    const a = billDueIn(1, 1, 'B1');
    const foreign = { ...billDueIn(1, 1, 'B9'), vendorId: fixtureId<'VendorId'>() as VendorId };
    const cases: [Parameters<typeof settleBills>[1], string][] = [
      [[{ billId: foreign.id, amount: inr(1) }], 'PURCHASING_VENDOR_MISMATCH'],
      [[{ billId: fixtureId(), amount: inr(1) }], 'PURCHASING_BILL_NOT_FOUND'],
      [
        [
          { billId: a.id, amount: inr(1) },
          { billId: a.id, amount: inr(1) },
        ],
        'VALIDATION_FAILED',
      ],
      [[{ billId: a.id, amount: inr(119) }], 'PURCHASING_OVERPAYMENT'],
      [[], 'PURCHASING_EMPTY_DOCUMENT'],
    ];
    for (const [allocations, code] of cases) {
      const result = settleBills(VENDOR, allocations, [a, foreign], FIXTURE_NOW);
      expect(!result.ok && result.error.code).toBe(code);
    }
  });
});
