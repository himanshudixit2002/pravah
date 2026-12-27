import { Money, Quantity } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { resolvePlaceOfSupply, WALK_IN_CUSTOMER } from './customer-snapshot';
import { flatDiscount, percentDiscount } from './discount';
import { finishPricing, grossOf, prepareLines, verifyTotals } from './pricing';
import { aLine, FIXTURE_BUYER, inr, priceFixture, simpleGst } from './testing/fixtures';

describe('prepareLines', () => {
  it('applies line discounts, then shares the bill discount by net amount', () => {
    const prepared = prepareLines({
      lines: [
        aLine({ id: 'a', unitPrice: inr(10_000), quantity: Quantity.of(2), discount: percentDiscount(1000) }),
        aLine({ id: 'b', unitPrice: inr(5_000), quantity: Quantity.of('1.5', 'kg') }),
      ],
      billDiscount: flatDiscount(inr(1_000)),
      extraDiscounts: [inr(500)],
      currency: 'INR',
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    const [a, b] = prepared.value;
    expect(a?.gross).toEqual(inr(20_000));
    expect(a?.lineDiscount).toEqual(inr(2_000));
    expect(b?.gross).toEqual(inr(7_500));
    // nets 18000 and 7500 share 1500 of bill discounts: 1059 and 441 (largest remainder)
    expect(a?.billDiscount.add(b?.billDiscount ?? inr(0))).toEqual(inr(1_500));
    expect(a?.billDiscount).toEqual(inr(1_059));
    expect(b?.net).toEqual(inr(7_500 - 441));
    expect(a?.lineNo).toBe(1);
  });

  it('rounds quantity × price half-up to the paisa', () => {
    expect(grossOf({ unitPrice: inr(333), quantity: Quantity.of('0.5') })).toEqual(inr(167));
    expect(grossOf({ unitPrice: inr(999), quantity: Quantity.of('0.001') })).toEqual(inr(1));
  });

  it('refuses empty, duplicate, over-discounted and malformed lines', () => {
    const run = (lines: Parameters<typeof prepareLines>[0]['lines'], extra: Money[] = []) =>
      prepareLines({ lines, billDiscount: null, extraDiscounts: extra, currency: 'INR' });
    const codes = [
      run([]),
      run([aLine({ id: 'a' }), aLine({ id: 'a' })]),
      run([aLine({ id: 'a' })], [inr(20_000)]),
      run([aLine({ id: 'a', description: ' ' })]),
      run([aLine({ id: 'a', quantity: Quantity.of(0) })]),
      run([aLine({ id: 'a', unitPrice: Money.of(1, 'USD') })]),
      run([aLine({ id: 'a', taxRateBasisPoints: 10_001n })]),
      run([aLine({ id: 'a', hsnSac: '12' })]),
      run([aLine({ id: 'a', discount: flatDiscount(inr(10_001)) })]),
      run([aLine({ id: 'a', unitPrice: inr(-1) })]),
      run(Array.from({ length: 201 }, (_, i) => aLine({ id: `l${i}` }))),
    ].map((r) => (!r.ok ? r.error.code : 'ok'));
    expect(codes).toEqual([
      'SALES_INVOICE_EMPTY',
      'SALES_LINE_INVALID',
      'SALES_DISCOUNT_INVALID',
      'SALES_LINE_INVALID',
      'SALES_LINE_INVALID',
      'SALES_CURRENCY_MISMATCH',
      'SALES_LINE_INVALID',
      'SALES_LINE_INVALID',
      'SALES_DISCOUNT_INVALID',
      'SALES_LINE_INVALID',
      'SALES_LINE_INVALID',
    ]);
  });
});

describe('finishPricing and totals invariants', () => {
  it('prices a two-line invoice with CGST/SGST and rupee round-off', () => {
    const doc = priceFixture([
      aLine({ id: 'a', unitPrice: inr(10_050) }),
      aLine({ id: 'b', unitPrice: inr(2_000), taxRateBasisPoints: 500n }),
    ]);
    expect(doc.totals.taxableTotal).toEqual(inr(12_050));
    expect(doc.totals.taxTotal).toEqual(inr(1_810 + 100));
    expect(doc.totals.grandTotal).toEqual(inr(14_000));
    expect(doc.totals.roundOff).toEqual(inr(14_000 - 13_960));
    expect(doc.totals.breakup.map((b) => `${b.taxType}@${b.ratePercent}`)).toEqual([
      'CGST@9',
      'SGST@9',
      'CGST@2.5',
      'SGST@2.5',
    ]);
  });

  it('keeps grand total = Σ payable + round-off for random carts (property)', () => {
    const lineArb = fc.record({
      price: fc.integer({ min: 0, max: 5_000_000 }),
      qty: fc.integer({ min: 1, max: 50_000 }),
      rate: fc.constantFrom(0n, 500n, 1200n, 1800n, 2800n),
      pct: fc.integer({ min: 0, max: 5000 }),
    });
    fc.assert(
      fc.property(
        fc.array(lineArb, { minLength: 1, maxLength: 8 }),
        fc.boolean(),
        fc.boolean(),
        (specs, interState, reverseCharge) => {
          const lines = specs.map((s, i) =>
            aLine({
              id: `l${i}`,
              unitPrice: inr(s.price),
              quantity: Quantity.fromScaled(BigInt(s.qty), 'pcs'),
              taxRateBasisPoints: s.rate,
              discount: percentDiscount(s.pct),
            }),
          );
          const doc = priceFixture(lines, { placeOfSupply: interState ? '29' : '27', reverseCharge });
          expect(verifyTotals(doc, reverseCharge).ok).toBe(true);
          const payable = Money.sum(
            doc.lines.map((l) => (reverseCharge ? l.taxable : l.total)),
            'INR',
          );
          expect(doc.totals.grandTotal.equals(payable.add(doc.totals.roundOff))).toBe(true);
          expect(doc.totals.roundOff.abs().lessThanOrEqual(inr(50))).toBe(true);
          expect(doc.totals.grandTotal.amount % 100n).toBe(0n);
        },
      ),
    );
  });

  it('detects tampered totals', () => {
    const doc = priceFixture([aLine({ id: 'a' })]);
    const tampered = { ...doc, totals: { ...doc.totals, grandTotal: doc.totals.grandTotal.add(inr(100)) } };
    const checked = verifyTotals(tampered, false);
    expect(!checked.ok && checked.error.code).toBe('SALES_TOTALS_INVALID');
    const badLine = { ...doc, lines: doc.lines.map((l) => ({ ...l, total: l.total.add(inr(1)) })) };
    expect(verifyTotals(badLine, false).ok).toBe(false);
    const prepared = prepareLines({ lines: [aLine({ id: 'a' })], billDiscount: null, extraDiscounts: [], currency: 'INR' });
    if (!prepared.ok) throw new Error('setup');
    const empty = simpleGst({
      supplierStateCode: '27',
      placeOfSupplyStateCode: '27',
      isComposition: false,
      reverseCharge: false,
      rounding: 'line',
      roundTotal: true,
      lines: [],
    });
    if (!empty.ok) throw new Error('setup');
    const dropped = finishPricing(prepared.value, empty.value, false, 'INR');
    expect(!dropped.ok && dropped.error.code).toBe('SALES_TOTALS_INVALID');
  });
});

describe('place of supply', () => {
  it('prefers explicit, then GSTIN state, then address, then the supplier state', () => {
    expect(resolvePlaceOfSupply('29', FIXTURE_BUYER, '27')).toEqual({ ok: true, value: '29' });
    expect(resolvePlaceOfSupply(null, { ...FIXTURE_BUYER, gstin: '29AAPFU0939F1ZV' }, '27')).toEqual({ ok: true, value: '29' });
    expect(resolvePlaceOfSupply(null, FIXTURE_BUYER, '29')).toEqual({ ok: true, value: '27' });
    expect(resolvePlaceOfSupply(null, WALK_IN_CUSTOMER, '07')).toEqual({ ok: true, value: '07' });
    const none = resolvePlaceOfSupply(null, null, null);
    expect(!none.ok && none.error.code).toBe('SALES_PLACE_OF_SUPPLY_REQUIRED');
  });
});
