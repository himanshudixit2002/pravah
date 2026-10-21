import { Money, Quantity } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { type TaxCalculator } from '../../domain/ports';
import { STANDARD_GST_RATES_BP, type TaxInput, type TaxLineInput } from '../../domain/tax-types';

const paise = (n: bigint | number) => Money.of(n, 'INR');

function line(overrides: Partial<TaxLineInput> = {}): TaxLineInput {
  return {
    lineId: 'L1',
    taxableAmountOrPrice: paise(10_000),
    quantity: Quantity.of(1),
    rateBasisPoints: 1800n,
    cessBasisPoints: 0n,
    isInclusive: false,
    supplyType: 'taxable',
    ...overrides,
  };
}

function document(overrides: Partial<TaxInput> = {}): TaxInput {
  return {
    supplierStateCode: '27',
    placeOfSupplyStateCode: '27',
    isComposition: false,
    reverseCharge: false,
    rounding: 'line',
    lines: [line()],
    ...overrides,
  };
}

const arbDocument = fc
  .array(
    fc.record({
      amount: fc.bigInt({ min: 0n, max: 1_000_000_00n }),
      rate: fc.constantFrom(...STANDARD_GST_RATES_BP),
      inclusive: fc.boolean(),
    }),
    { minLength: 0, maxLength: 6 },
  )
  .chain((lines) =>
    fc.constantFrom('line', 'invoice').map((rounding) =>
      document({
        rounding,
        lines: lines.map((l, i) =>
          line({
            lineId: `L${i}`,
            taxableAmountOrPrice: paise(l.amount),
            rateBasisPoints: l.rate,
            isInclusive: l.inclusive,
          }),
        ),
      }),
    ),
  );

/**
 * What every tax regime must satisfy regardless of its rules: it names a country, is deterministic,
 * balances (lines against breakup against totals, round-off bounded by half a rupee), never produces a
 * negative tax from non-negative input, treats an inclusive price as taxable plus tax, and rejects
 * malformed input through `Result` rather than by throwing.
 */
export const taxCalculatorContract: ContractSuite<TaxCalculator> = (factory) => {
  it('names its country', async () => {
    const calc = await factory();
    expect(calc.countryCode).toMatch(/^[A-Z0-9-]{2,}$/);
  });

  it('is deterministic', async () => {
    const calc = await factory();
    const input = document({ lines: [line(), line({ lineId: 'L2', isInclusive: true })] });
    expect(calc.calculate(input)).toEqual(calc.calculate(input));
  });

  it('balances lines, breakup and totals and never goes negative (property)', async () => {
    const calc = await factory();
    fc.assert(
      fc.property(arbDocument, (input) => {
        const result = calc.calculate(input);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const r = result.value;
        expect(Money.sum(r.lines.map((l) => l.taxAmount)).equals(r.taxTotal)).toBe(true);
        expect(Money.sum(r.breakup.map((b) => b.taxAmount)).equals(r.taxTotal)).toBe(true);
        expect(Money.sum(r.lines.map((l) => l.taxableAmount)).equals(r.taxableTotal)).toBe(true);
        expect(r.subtotal.equals(r.taxableTotal.add(r.taxTotal))).toBe(true);
        expect(r.grandTotal.equals(r.subtotal.add(r.roundOff))).toBe(true);
        expect(r.roundOff.abs().amount <= 50n).toBe(true);
        expect(r.taxTotal.isNegative()).toBe(false);
        for (const l of r.lines) {
          expect(l.taxAmount.isNegative()).toBe(false);
          expect(l.total.equals(l.taxableAmount.add(l.taxAmount))).toBe(true);
          for (const t of l.taxes) expect(t.amount.isNegative()).toBe(false);
        }
        expect(r.totalInWords.length).toBeGreaterThan(0);
      }),
      { numRuns: 150 },
    );
  });

  it('treats an inclusive price as taxable plus tax, consistent with the exclusive path', async () => {
    const calc = await factory();
    const price = paise(99_999);
    const inclusive = calc.calculate(
      document({ lines: [line({ taxableAmountOrPrice: price, isInclusive: true })] }),
    );
    expect(inclusive.ok).toBe(true);
    if (!inclusive.ok) return;
    const l = inclusive.value.lines[0];
    expect(l?.total.equals(price)).toBe(true);
    const exclusive = calc.calculate(
      document({ lines: [line({ taxableAmountOrPrice: l?.taxableAmount ?? price })] }),
    );
    expect(exclusive.ok).toBe(true);
    if (!exclusive.ok) return;
    const tolerance = BigInt(Math.max(1, exclusive.value.lines[0]?.taxes.length ?? 1));
    const diff = exclusive.value.taxTotal.subtract(inclusive.value.taxTotal).abs().amount;
    expect(diff <= tolerance).toBe(true);
  });

  it('rejects malformed input as a Result', async () => {
    const calc = await factory();
    expect(
      calc.calculate(document({ lines: [line({ taxableAmountOrPrice: paise(-1) })] })).ok,
    ).toBe(false);
    expect(calc.calculate(document({ lines: [line(), line()] })).ok).toBe(false);
    expect(calc.calculate(document({ supplierStateCode: 'zz' })).ok).toBe(false);
    expect(calc.calculate(document({ lines: [line({ rateBasisPoints: 20_000n })] })).ok).toBe(
      false,
    );
  });

  it('handles an empty document', async () => {
    const calc = await factory();
    const result = calc.calculate(document({ lines: [] }));
    expect(result.ok && result.value.grandTotal.isZero()).toBe(true);
    expect(result.ok && result.value.lines).toEqual([]);
  });
};
