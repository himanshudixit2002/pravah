import { Money, Quantity, err, ok } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { TaxErrors } from './errors';
import { IndianGstCalculator, buildBreakup } from './indian-gst-calculator';
import {
  STANDARD_GST_RATES_BP,
  type TaxInput,
  type TaxLineInput,
  type TaxResult,
} from './tax-types';
import { type WithholdingCalculator } from './withholding';

const calc = new IndianGstCalculator();
const paise = (n: bigint | number) => Money.of(n, 'INR');

function line(overrides: Partial<TaxLineInput> = {}): TaxLineInput {
  return {
    lineId: overrides.lineId ?? 'L1',
    taxableAmountOrPrice: overrides.taxableAmountOrPrice ?? paise(10_000),
    quantity: overrides.quantity ?? Quantity.of(1),
    rateBasisPoints: overrides.rateBasisPoints ?? 1800n,
    cessBasisPoints: overrides.cessBasisPoints ?? 0n,
    isInclusive: overrides.isInclusive ?? false,
    supplyType: overrides.supplyType ?? 'taxable',
    ...(overrides.cessPerUnit === undefined ? {} : { cessPerUnit: overrides.cessPerUnit }),
    ...(overrides.hsnSac === undefined ? {} : { hsnSac: overrides.hsnSac }),
  };
}

function input(overrides: Partial<TaxInput> = {}): TaxInput {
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

function run(overrides: Partial<TaxInput> = {}): TaxResult {
  const result = calc.calculate(input(overrides));
  if (!result.ok) throw new Error(result.error.toString());
  return result.value;
}

const byType = (result: TaxResult, type: string) =>
  result.breakup
    .filter((b) => b.taxType === type)
    .reduce((acc, b) => acc.add(b.taxAmount), paise(0));

describe('IndianGstCalculator', () => {
  it('splits intra-state supplies into CGST and SGST halves', () => {
    const result = run();
    expect(result.isInterState).toBe(false);
    expect(result.documentKind).toBe('tax_invoice');
    expect(result.lines[0]?.taxes.map((t) => [t.taxType, t.ratePercent, t.amount.amount])).toEqual([
      ['CGST', '9', 900n],
      ['SGST', '9', 900n],
    ]);
    expect(result.taxTotal.amount).toBe(1800n);
    expect(result.grandTotal.amount).toBe(11_800n);
    expect(result.roundOff.isZero()).toBe(true);
    expect(result.totalInWords).toBe('Rupees One Hundred Eighteen Only');
  });

  it('charges IGST across states and on exports', () => {
    const inter = run({ placeOfSupplyStateCode: '29' });
    expect(inter.isInterState).toBe(true);
    expect(inter.lines[0]?.taxes.map((t) => [t.taxType, t.rateBasisPoints])).toEqual([
      ['IGST', 1800n],
    ]);
    expect(byType(inter, 'IGST').amount).toBe(1800n);
    const exported = run({ placeOfSupplyStateCode: '96', lines: [line({ rateBasisPoints: 0n })] });
    expect(exported.isInterState).toBe(true);
    expect(exported.taxTotal.isZero()).toBe(true);
    expect(exported.breakup[0]?.taxType).toBe('IGST');
  });

  it.each([
    [0n, 0n, '0'],
    [25n, 12n, '0.125'],
    [300n, 150n, '1.5'],
    [500n, 250n, '2.5'],
    [1200n, 600n, '6'],
    [1800n, 900n, '9'],
    [2800n, 1400n, '14'],
    [4000n, 2000n, '20'],
  ])('handles the %s bp slab (half %s bp, %s%%)', (rate, halfBp, percent) => {
    const result = run({
      lines: [line({ rateBasisPoints: rate, taxableAmountOrPrice: paise(1_000_000) })],
    });
    const cgst = result.lines[0]?.taxes[0];
    expect(cgst?.rateBasisPoints).toBe(halfBp);
    expect(cgst?.ratePercent).toBe(percent);
    expect(result.taxTotal.amount).toBe((1_000_000n * rate) / 10_000n);
  });

  it('rounds the 0.25% halves exactly: 0.125% of ₹1000 is 125 paise each', () => {
    const result = run({
      lines: [line({ rateBasisPoints: 25n, taxableAmountOrPrice: paise(100_000) })],
    });
    expect(result.lines[0]?.taxes.map((t) => t.amount.amount)).toEqual([125n, 125n]);
  });

  it('adds ad valorem cess and specific per-unit cess as one CESS component', () => {
    const result = run({
      lines: [
        line({
          rateBasisPoints: 2800n,
          cessBasisPoints: 1200n,
          cessPerUnit: paise(50),
          quantity: Quantity.of('2.5'),
          taxableAmountOrPrice: paise(10_000),
        }),
      ],
    });
    const cess = result.lines[0]?.taxes.find((t) => t.taxType === 'CESS');
    // 12% of 100.00 = 12.00 plus 0.50 x 2.5 units = 1.25
    expect(cess?.amount.amount).toBe(1325n);
    expect(cess?.ratePercent).toBe('12');
    expect(result.taxTotal.amount).toBe(1400n + 1400n + 1325n);
    expect(result.breakup.map((b) => b.taxType)).toEqual(['CGST', 'SGST', 'CESS']);
  });

  it('carries a specific cess even when the ad valorem cess is zero', () => {
    const result = run({
      lines: [line({ cessPerUnit: paise(400_00), quantity: Quantity.of(3, 'kg') })],
    });
    const cess = result.lines[0]?.taxes.find((t) => t.taxType === 'CESS');
    expect(cess?.amount.amount).toBe(1200_00n);
    expect(cess?.ratePercent).toBe('0');
  });

  it('back-calculates inclusive prices: ₹118 at 18% is ₹100 taxable', () => {
    const result = run({
      lines: [line({ taxableAmountOrPrice: paise(11_800), isInclusive: true })],
    });
    expect(result.lines[0]?.taxableAmount.amount).toBe(10_000n);
    expect(result.lines[0]?.taxes.map((t) => t.amount.amount)).toEqual([900n, 900n]);
    expect(result.lines[0]?.total.amount).toBe(11_800n);
  });

  it('keeps inclusive line totals equal to the price, cess included', () => {
    const result = run({
      lines: [
        line({
          taxableAmountOrPrice: paise(99_999),
          isInclusive: true,
          rateBasisPoints: 2800n,
          cessBasisPoints: 1200n,
          cessPerUnit: paise(100),
          quantity: Quantity.of(7),
        }),
      ],
    });
    expect(result.lines[0]?.total.amount).toBe(99_999n);
    const cess = result.lines[0]?.taxes.find((t) => t.taxType === 'CESS');
    expect(cess?.amount.amount).toBeGreaterThan(700n);
  });

  it('refuses an inclusive price smaller than its specific cess', () => {
    const result = calc.calculate(
      input({
        lines: [
          line({ taxableAmountOrPrice: paise(50), isInclusive: true, cessPerUnit: paise(100) }),
        ],
      }),
    );
    expect(result).toEqual(err(expect.objectContaining({ code: TaxErrors.NegativeAmount.code })));
  });

  it('composition dealers issue a bill of supply with no tax', () => {
    const result = run({
      isComposition: true,
      lines: [line(), line({ lineId: 'L2', isInclusive: true })],
    });
    expect(result.documentKind).toBe('bill_of_supply');
    expect(result.taxTotal.isZero()).toBe(true);
    expect(result.breakup).toEqual([
      expect.objectContaining({
        taxType: 'NONE',
        taxableAmount: paise(20_000),
        taxAmount: paise(0),
      }),
    ]);
    expect(result.lines[1]?.taxableAmount.amount).toBe(10_000n);
  });

  it('reports exempt and non-GST lines as NONE and nil-rated lines as 0% GST heads', () => {
    const result = run({
      lines: [
        line({ lineId: 'E', supplyType: 'exempt' }),
        line({ lineId: 'N', supplyType: 'nil_rated' }),
        line({ lineId: 'G', supplyType: 'non_gst' }),
      ],
    });
    expect(result.documentKind).toBe('bill_of_supply');
    expect(result.lines.map((l) => l.taxes.map((t) => t.taxType))).toEqual([
      ['NONE'],
      ['CGST', 'SGST'],
      ['NONE'],
    ]);
    expect(result.breakup.map((b) => [b.taxType, b.ratePercent, b.taxableAmount.amount])).toEqual([
      ['CGST', '0', 10_000n],
      ['SGST', '0', 10_000n],
      ['NONE', '0', 20_000n],
    ]);
    expect(result.taxTotal.isZero()).toBe(true);
  });

  it('under reverse charge the tax is computed but not collected', () => {
    const result = run({ reverseCharge: true });
    expect(result.taxTotal.amount).toBe(1800n);
    expect(result.taxPayableByRecipient.amount).toBe(1800n);
    expect(result.subtotal.amount).toBe(10_000n);
    expect(result.grandTotal.amount).toBe(10_000n);
    expect(result.lines[0]?.total.amount).toBe(11_800n);
  });

  it('rounds the invoice to the rupee with a round-off line, or not when asked', () => {
    const lines = [line({ taxableAmountOrPrice: paise(10_049) })];
    const rounded = run({ lines });
    // 9% of 100.49 = 9.0441 -> 9.04 per head.
    expect(rounded.subtotal.amount).toBe(11_857n);
    expect(rounded.grandTotal.amount).toBe(11_900n);
    expect(rounded.roundOff.amount).toBe(43n);
    const raw = run({ lines, roundTotal: false });
    expect(raw.grandTotal.amount).toBe(11_857n);
    expect(raw.roundOff.isZero()).toBe(true);
  });

  it('invoice rounding taxes each group once and shares it back to the lines', () => {
    // Three lines of 33.33 at 18%: per-line CGST 3.00 each (2.9997 -> 3.00), summed 9.00;
    // invoice-level: 9% of 99.99 = 8.9991 -> 9.00. Same here, so pick amounts where they differ.
    const lines = [1_001n, 1_001n, 1_001n].map((amount, i) =>
      line({ lineId: `L${i}`, taxableAmountOrPrice: paise(amount), rateBasisPoints: 500n }),
    );
    const perLine = run({ lines, rounding: 'line' });
    const perInvoice = run({ lines, rounding: 'invoice' });
    // 2.5% of 10.01 = 0.25025 -> 25 each (x3 = 75); 2.5% of 30.03 = 0.75075 -> 75.
    expect(perLine.breakup[0]?.taxAmount.amount).toBe(75n);
    expect(perInvoice.breakup[0]?.taxAmount.amount).toBe(75n);
    const odd = [1_010n, 1_010n, 1_010n].map((amount, i) =>
      line({ lineId: `L${i}`, taxableAmountOrPrice: paise(amount), rateBasisPoints: 300n }),
    );
    // 1.5% of 10.10 = 0.1515 -> 15 each (45); 1.5% of 30.30 = 0.4545 -> 45. Try 1.5% of 10.03 = 15.045 -> 15 x3 = 45 vs 45.135 -> 45.
    const perLineOdd = run({ lines: odd, rounding: 'line' });
    const perInvoiceOdd = run({ lines: odd, rounding: 'invoice' });
    expect(perLineOdd.taxTotal.amount).toBe(90n);
    expect(perInvoiceOdd.taxTotal.amount).toBe(90n);
    const differing = [1_003n, 1_003n, 1_003n, 1_003n].map((amount, i) =>
      line({ lineId: `L${i}`, taxableAmountOrPrice: paise(amount), rateBasisPoints: 300n }),
    );
    // 1.5% of 10.03 = 15.045 -> 15 x4 = 60 per line; 1.5% of 40.12 = 60.18 -> 60. Use 5%: 2.5% of 10.03 = 25.075 -> 25 x4 = 100 vs 100.3 -> 100.
    const atFive = differing.map((l) => ({ ...l, rateBasisPoints: 1200n }));
    // 6% of 10.03 = 60.18 -> 60 x4 = 240; 6% of 40.12 = 240.72 -> 241.
    const lineMode = run({ lines: atFive, rounding: 'line' });
    const invoiceMode = run({ lines: atFive, rounding: 'invoice' });
    expect(lineMode.breakup[0]?.taxAmount.amount).toBe(240n);
    expect(invoiceMode.breakup[0]?.taxAmount.amount).toBe(241n);
    expect(invoiceMode.lines.map((l) => l.taxes[0]?.amount.amount)).toEqual([61n, 60n, 60n, 60n]);
    expect(Money.sum(invoiceMode.lines.map((l) => l.taxAmount)).equals(invoiceMode.taxTotal)).toBe(
      true,
    );
  });

  it('invoice rounding keeps the specific cess per line', () => {
    const lines = [0, 1].map((i) =>
      line({
        lineId: `L${i}`,
        cessPerUnit: paise(100),
        quantity: Quantity.of(2),
        cessBasisPoints: 100n,
      }),
    );
    const result = run({ lines, rounding: 'invoice' });
    const cess = result.lines.map((l) => l.taxes.find((t) => t.taxType === 'CESS')?.amount.amount);
    expect(cess).toEqual([300n, 300n]);
  });

  it('speaks Hindi when asked', () => {
    expect(run({ locale: 'hi' }).totalInWords).toBe('एक सौ अठारह रुपये मात्र');
  });

  it('hands the totals to the withholding hook', () => {
    const tds: WithholdingCalculator = {
      calculate: (w) =>
        ok({ tds: Money.of(w.taxableTotal.amount / 10n, 'INR'), tcs: Money.zero('INR') }),
    };
    const withTds = new IndianGstCalculator({ withholding: tds }).calculate(input());
    expect(withTds.ok && withTds.value.withholding.tds.amount).toBe(1000n);
    const failing: WithholdingCalculator = { calculate: () => err(TaxErrors.AmountTooLarge()) };
    const failed = new IndianGstCalculator({ withholding: failing }).calculate(input());
    expect(failed.ok).toBe(false);
  });

  it('handles an empty document', () => {
    const result = run({ lines: [] });
    expect(result.grandTotal.isZero()).toBe(true);
    expect(result.breakup).toEqual([]);
    expect(result.documentKind).toBe('tax_invoice');
    expect(result.totalInWords).toBe('Rupees Zero Only');
  });

  describe('validation', () => {
    it.each([
      [
        'unknown supplier state',
        input({ supplierStateCode: '99' }),
        TaxErrors.InvalidStateCode.code,
      ],
      [
        'export code as supplier',
        input({ supplierStateCode: '96' }),
        TaxErrors.InvalidStateCode.code,
      ],
      [
        'unknown place of supply',
        input({ placeOfSupplyStateCode: '00' }),
        TaxErrors.InvalidStateCode.code,
      ],
      ['duplicate line ids', input({ lines: [line(), line()] }), TaxErrors.DuplicateLine.code],
      [
        'negative amount',
        input({ lines: [line({ taxableAmountOrPrice: paise(-1) })] }),
        TaxErrors.NegativeAmount.code,
      ],
      [
        'negative quantity',
        input({ lines: [line({ quantity: Quantity.of(-1) })] }),
        TaxErrors.NegativeAmount.code,
      ],
      [
        'negative cess per unit',
        input({ lines: [line({ cessPerUnit: paise(-1) })] }),
        TaxErrors.NegativeAmount.code,
      ],
      [
        'rate above 100%',
        input({ lines: [line({ rateBasisPoints: 10_001n })] }),
        TaxErrors.InvalidRate.code,
      ],
      [
        'negative rate',
        input({ lines: [line({ rateBasisPoints: -1n })] }),
        TaxErrors.InvalidRate.code,
      ],
      [
        'cess above 100%',
        input({ lines: [line({ cessBasisPoints: 10_001n })] }),
        TaxErrors.InvalidRate.code,
      ],
      [
        'mixed currencies',
        input({
          lines: [line(), line({ lineId: 'L2', taxableAmountOrPrice: Money.of(1, 'USD') })],
        }),
        TaxErrors.CurrencyMismatch.code,
      ],
      [
        'cess in another currency',
        input({ lines: [line({ cessPerUnit: Money.of(1, 'USD') })] }),
        TaxErrors.CurrencyMismatch.code,
      ],
    ])('rejects %s', (_name, bad, code) => {
      const result = calc.calculate(bad);
      expect(result.ok).toBe(false);
      expect(!result.ok && result.error.code).toBe(code);
    });
  });

  describe('properties', () => {
    const arbLine = (index: number) =>
      fc
        .record({
          amount: fc.bigInt({ min: 0n, max: 10_000_000_00n }),
          rate: fc.constantFrom(...STANDARD_GST_RATES_BP),
          cess: fc.constantFrom(0n, 0n, 100n, 1200n, 6000n),
          cessPerUnit: fc.option(fc.bigInt({ min: 0n, max: 100_00n }), { nil: undefined }),
          quantity: fc.integer({ min: 0, max: 5000 }),
          inclusive: fc.boolean(),
          supplyType: fc.constantFrom(
            'taxable',
            'taxable',
            'taxable',
            'exempt',
            'nil_rated',
            'non_gst',
          ),
        })
        .map((r) =>
          line({
            lineId: `L${index}`,
            taxableAmountOrPrice: paise(r.amount),
            rateBasisPoints: r.rate,
            cessBasisPoints: r.cess,
            cessPerUnit: r.cessPerUnit === undefined ? undefined : paise(r.cessPerUnit),
            quantity: Quantity.fromScaled(BigInt(r.quantity), 'pcs'),
            isInclusive: r.inclusive,
            supplyType: r.supplyType,
          }),
        );
    const arbInput = fc
      .record({
        lines: fc.array(fc.integer({ min: 0, max: 5 }), { minLength: 0, maxLength: 8 }),
        rounding: fc.constantFrom('line', 'invoice'),
        inter: fc.boolean(),
        reverseCharge: fc.boolean(),
        composition: fc.boolean(),
      })
      .chain((r) =>
        fc.tuple(...r.lines.map((_, i) => arbLine(i))).map((lines) =>
          input({
            lines,
            rounding: r.rounding,
            placeOfSupplyStateCode: r.inter ? '29' : '27',
            reverseCharge: r.reverseCharge,
            isComposition: r.composition,
          }),
        ),
      );

    it('balances: lines sum to the breakup and the grand total adds up with a bounded round-off', () => {
      fc.assert(
        fc.property(arbInput, (document) => {
          const result = calc.calculate(document);
          if (!result.ok) {
            // Only an inclusive price below its specific cess is refused for valid-looking input.
            expect(result.error.code).toBe(TaxErrors.NegativeAmount.code);
            return;
          }
          const r = result.value;
          const lineTax = Money.sum(r.lines.map((l) => l.taxAmount));
          const breakupTax = Money.sum(r.breakup.map((b) => b.taxAmount));
          expect(lineTax.equals(r.taxTotal)).toBe(true);
          expect(breakupTax.equals(r.taxTotal)).toBe(true);
          expect(Money.sum(r.lines.map((l) => l.taxableAmount)).equals(r.taxableTotal)).toBe(true);
          const expectedSubtotal = document.reverseCharge
            ? r.taxableTotal
            : r.taxableTotal.add(r.taxTotal);
          expect(r.subtotal.equals(expectedSubtotal)).toBe(true);
          expect(r.grandTotal.equals(r.subtotal.add(r.roundOff))).toBe(true);
          expect(r.roundOff.abs().amount <= 50n).toBe(true);
          expect(r.grandTotal.amount % 100n).toBe(0n);
          for (const l of r.lines) {
            for (const t of l.taxes) expect(t.amount.isNegative()).toBe(false);
            expect(l.total.equals(l.taxableAmount.add(l.taxAmount))).toBe(true);
          }
          expect(calc.calculate(document)).toEqual(result);
        }),
        { numRuns: 300 },
      );
    });

    it('inclusive lines total exactly their price under line rounding', () => {
      fc.assert(
        fc.property(arbInput, (document) => {
          const lines = document.lines.map((l) => ({ ...l, isInclusive: true }));
          const result = calc.calculate({ ...document, lines, rounding: 'line' });
          if (!result.ok) return;
          result.value.lines.forEach((l, i) => {
            expect(l.total.equals(lines[i]?.taxableAmountOrPrice ?? paise(0))).toBe(true);
          });
        }),
        { numRuns: 200 },
      );
    });

    it('invoice rounding differs from line rounding by at most one paisa per line and group', () => {
      fc.assert(
        fc.property(arbInput, (document) => {
          const byLine = calc.calculate({ ...document, rounding: 'line' });
          const byInvoice = calc.calculate({ ...document, rounding: 'invoice' });
          if (!byLine.ok || !byInvoice.ok) return;
          const groups = byLine.value.breakup.length;
          const lines = byLine.value.lines.length;
          const diff = byLine.value.taxTotal.subtract(byInvoice.value.taxTotal).abs().amount;
          expect(diff <= BigInt(groups + lines)).toBe(true);
        }),
        { numRuns: 200 },
      );
    });
  });
});

describe('buildBreakup', () => {
  it('orders groups by tax head then rate', () => {
    const result = run({
      lines: [
        line({ lineId: 'A', rateBasisPoints: 1800n, cessBasisPoints: 100n }),
        line({ lineId: 'B', rateBasisPoints: 500n }),
        line({ lineId: 'C', supplyType: 'exempt' }),
      ],
    });
    expect(buildBreakup(result.lines).map((b) => `${b.taxType}:${b.ratePercent}`)).toEqual([
      'CGST:2.5',
      'CGST:9',
      'SGST:2.5',
      'SGST:9',
      'CESS:1',
      'NONE:0',
    ]);
  });
});
