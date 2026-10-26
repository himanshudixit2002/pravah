import { Money } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkTaxConsistency, documentTotals, payableShare, zeroTotals } from './taxes';
import { intraStateTax, paise } from './testing/fixtures';

const lineArb = fc.record({
  taxable: fc.bigInt({ min: 0n, max: 10_000_000_000n }),
  rate: fc.constantFrom(0, 500, 1200, 1800, 2800),
});

describe('document totals (property)', () => {
  it('subtotal, tax and total add up and the payable follows reverse charge', () => {
    fc.assert(
      fc.property(
        fc.array(lineArb, { minLength: 1, maxLength: 30 }),
        fc.boolean(),
        (specs, rcm) => {
          const priced = specs.map((s) => ({
            taxableAmount: paise(s.taxable),
            taxRateBasisPoints: s.rate,
          }));
          const { taxes, breakup } = intraStateTax(priced);
          const lines = priced.map((p, i) => ({
            taxableAmount: p.taxableAmount,
            taxAmount: taxes[i] ?? paise(0),
          }));
          const totals = documentTotals(lines, 'INR', rcm);
          const sumTaxable = specs.reduce((acc, s) => acc + s.taxable, 0n);
          expect(totals.subtotal.amount).toBe(sumTaxable);
          expect(totals.total.amount).toBe(totals.subtotal.amount + totals.taxTotal.amount);
          expect(totals.amountPayable.amount).toBe(
            rcm ? totals.subtotal.amount : totals.total.amount,
          );
          expect(totals.taxTotal.isNegative()).toBe(false);
          expect(checkTaxConsistency(lines, breakup, totals, rcm)).toEqual({
            ok: true,
            value: undefined,
          });
        },
      ),
    );
  });

  it('detects any tampering with a total or the breakup', () => {
    fc.assert(
      fc.property(
        fc.array(lineArb, { minLength: 1, maxLength: 10 }),
        fc.bigInt({ min: 1n, max: 1_000n }),
        fc.constantFrom('subtotal', 'taxTotal', 'total', 'amountPayable', 'breakup'),
        (specs, delta, field) => {
          const priced = specs.map((s) => ({
            taxableAmount: paise(s.taxable),
            taxRateBasisPoints: 1800,
          }));
          const { taxes, breakup } = intraStateTax(priced);
          const lines = priced.map((p, i) => ({
            taxableAmount: p.taxableAmount,
            taxAmount: taxes[i] ?? paise(0),
          }));
          const totals = documentTotals(lines, 'INR', false);
          const bump = (m: Money) => m.add(paise(delta));
          const tamperedTotals =
            field === 'breakup' ? totals : { ...totals, [field]: bump(totals[field]) };
          const tamperedBreakup =
            field === 'breakup' && breakup[0] !== undefined
              ? [{ ...breakup[0], taxAmount: bump(breakup[0].taxAmount) }, ...breakup.slice(1)]
              : breakup;
          const checked = checkTaxConsistency(lines, tamperedBreakup, tamperedTotals, false);
          expect(checked.ok).toBe(false);
        },
      ),
    );
  });
});

describe('tax consistency', () => {
  it('refuses mixed currencies and negative amounts, accepts an untaxed document without breakup', () => {
    const lines = [{ taxableAmount: paise(1000), taxAmount: paise(0) }];
    const totals = documentTotals(lines, 'INR', false);
    expect(checkTaxConsistency(lines, [], totals, false).ok).toBe(true);
    const usd = [{ taxableAmount: Money.of(1000, 'USD'), taxAmount: Money.of(0, 'USD') }];
    const mixed = checkTaxConsistency(usd, [], totals, false);
    expect(!mixed.ok && mixed.error.code).toBe('PURCHASING_CURRENCY_MISMATCH');
    const negative = [{ taxableAmount: paise(-1), taxAmount: paise(0) }];
    expect(
      checkTaxConsistency(negative, [], documentTotals(negative, 'INR', false), false).ok,
    ).toBe(false);
    const taxedWithoutBreakup = [{ taxableAmount: paise(1000), taxAmount: paise(180) }];
    expect(
      checkTaxConsistency(
        taxedWithoutBreakup,
        [],
        documentTotals(taxedWithoutBreakup, 'INR', false),
        false,
      ).ok,
    ).toBe(false);
  });

  it('shares a line of a note out of the payable the same way as the bill', () => {
    const amounts = { taxableAmount: paise(1000), taxAmount: paise(180) };
    expect(payableShare(amounts, false).amount).toBe(1180n);
    expect(payableShare(amounts, true).amount).toBe(1000n);
    expect(zeroTotals('INR').total.isZero()).toBe(true);
  });
});
