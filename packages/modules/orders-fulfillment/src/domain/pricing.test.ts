import { Money, Quantity } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  computeTotals,
  deliveryFeeFor,
  effectiveUnitPrice,
  extend,
  lineDisplayName,
  priceChanges,
  priceLine,
} from './pricing';
import { VARIANT_RICE, VARIANT_TEA, riceSnapshot, teaSnapshot } from './testing/fixtures';

const inr = (minor: number | bigint) => Money.of(minor, 'INR');
const qty = (value: string, unit: 'pcs' | 'kg' = 'pcs') => Quantity.of(value, unit);

describe('priceLine', () => {
  it('adds tax on top of exclusive prices', () => {
    const line = priceLine(teaSnapshot(), qty('2'));
    expect(line.unitPrice.amount).toBe(10_000n);
    expect(line.discount.amount).toBe(0n);
    expect(line.taxableAmount.amount).toBe(20_000n);
    expect(line.taxAmount.amount).toBe(1_000n);
    expect(line.total.amount).toBe(21_000n);
  });

  it('carves tax out of inclusive prices and rounds half up to the paisa', () => {
    // 1.5 kg × ₹80 = ₹120 incl. 5%: taxable 120 / 1.05 = 114.2857… → ₹114.29
    const line = priceLine(riceSnapshot(), qty('1.5', 'kg'));
    expect(line.total.amount).toBe(12_000n);
    expect(line.taxableAmount.amount).toBe(11_429n);
    expect(line.taxAmount.amount).toBe(571n);
  });

  it('applies a wholesale tier as a discount from the listed price', () => {
    const line = priceLine(riceSnapshot(), qty('10', 'kg'));
    expect(line.unitPrice.amount).toBe(8_000n);
    expect(line.discount.amount).toBe(5_000n);
    expect(line.total.amount).toBe(75_000n);
    expect(effectiveUnitPrice(riceSnapshot(), qty('9.999', 'kg')).amount).toBe(8_000n);
  });

  it('never charges a tier price above the selling price', () => {
    const odd = teaSnapshot({ wholesaleTiers: [{ minQuantity: 2, price: inr(11_000) }] });
    expect(effectiveUnitPrice(odd, qty('5')).amount).toBe(10_000n);
  });

  it('adds cess to the tax rate', () => {
    const line = priceLine(
      teaSnapshot({ taxRateBasisPoints: 2800, cessBasisPoints: 1200 }),
      qty('1'),
    );
    expect(line.taxAmount.amount).toBe(4_000n);
  });

  it('extends fractional quantities half up', () => {
    expect(extend(inr(333), qty('0.5')).amount).toBe(167n);
    expect(extend(inr(10_000), qty('0.001')).amount).toBe(10n);
  });

  it('names lines with their variant', () => {
    expect(lineDisplayName(teaSnapshot())).toBe('Masala Chai');
    expect(lineDisplayName(riceSnapshot())).toBe('Basmati Rice (Loose)');
  });
});

describe('totals', () => {
  it('sums lines and adds the delivery fee', () => {
    const lines = [priceLine(teaSnapshot(), qty('2')), priceLine(riceSnapshot(), qty('10', 'kg'))];
    const totals = computeTotals(lines, inr(4_000), 'INR');
    expect(totals.subtotal.amount).toBe(20_000n + 80_000n);
    expect(totals.discount.amount).toBe(5_000n);
    expect(totals.tax.amount).toBe(1_000n + 3_571n);
    expect(totals.deliveryFee.amount).toBe(4_000n);
    expect(totals.total.amount).toBe(21_000n + 75_000n + 4_000n);
  });

  it('charges delivery unless it is a pickup or the free-delivery bar is reached', () => {
    const charges = {
      deliveryFee: inr(4_000),
      minimumOrder: inr(0),
      freeDeliveryAbove: inr(50_000),
    };
    expect(deliveryFeeFor(false, inr(1_000), charges).amount).toBe(0n);
    expect(deliveryFeeFor(true, inr(49_999), charges).amount).toBe(4_000n);
    expect(deliveryFeeFor(true, inr(50_000), charges).amount).toBe(0n);
    expect(deliveryFeeFor(true, inr(1), { ...charges, freeDeliveryAbove: null }).amount).toBe(
      4_000n,
    );
  });

  it('keeps total = Σ line totals + fee and taxable + tax = line total for any cart (property)', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            price: fc.integer({ min: 0, max: 5_000_000 }),
            scaled: fc.integer({ min: 1, max: 50_000 }),
            rate: fc.constantFrom(0, 500, 1200, 1800, 2800),
            cess: fc.constantFrom(0, 100, 1200),
            inclusive: fc.boolean(),
            tier: fc.option(fc.integer({ min: 0, max: 5_000_000 }), { nil: null }),
          }),
          { minLength: 1, maxLength: 8 },
        ),
        fc.integer({ min: 0, max: 100_000 }),
        (rows, fee) => {
          const lines = rows.map((r) =>
            priceLine(
              teaSnapshot({
                sellingPrice: inr(r.price),
                taxRateBasisPoints: r.rate,
                cessBasisPoints: r.cess,
                isTaxInclusive: r.inclusive,
                wholesaleTiers: r.tier === null ? [] : [{ minQuantity: 1, price: inr(r.tier) }],
              }),
              Quantity.fromScaled(r.scaled, 'pcs'),
            ),
          );
          const totals = computeTotals(lines, inr(fee), 'INR');
          const sum = lines.reduce((acc, l) => acc + l.total.amount, 0n);
          expect(totals.total.amount).toBe(sum + BigInt(fee));
          for (const line of lines) {
            expect(line.taxableAmount.add(line.taxAmount).equals(line.total)).toBe(true);
            expect(line.discount.isNegative()).toBe(false);
            expect(line.taxAmount.isNegative()).toBe(false);
          }
          expect(totals.subtotal.subtract(totals.discount).amount).toBeLessThanOrEqual(sum);
        },
      ),
    );
  });
});

describe('priceChanges', () => {
  it('lists lines whose listed price moved, ignoring unchecked ones', () => {
    const snapshots = new Map([
      [VARIANT_TEA, teaSnapshot()],
      [VARIANT_RICE, riceSnapshot()],
    ]);
    const changes = priceChanges(
      [
        { variantId: VARIANT_TEA, expectedUnitPrice: inr(9_000) },
        { variantId: VARIANT_RICE, expectedUnitPrice: null },
      ],
      snapshots,
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]?.current.amount).toBe(10_000n);
    expect(
      priceChanges([{ variantId: VARIANT_TEA, expectedUnitPrice: inr(10_000) }], snapshots),
    ).toEqual([]);
  });
});
