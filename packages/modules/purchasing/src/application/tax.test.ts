import { Money, Quantity, asId, type OrganizationId } from '@pravah/kernel';
import { IndianGstCalculator } from '@pravah/tax';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkTaxConsistency, documentTotals, type TaxContext } from '../domain/taxes';
import { buildGstin } from '../domain/gstin';
import { aVendor } from '../domain/testing/fixtures';
import { InMemoryBusinessProfiles } from '../infrastructure/in-memory';
import { computeTaxes, resolveTaxContext, type TaxableLine } from './tax';

const calculator = new IndianGstCalculator();
const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') as OrganizationId;
const INTRA: TaxContext = {
  supplierStateCode: '27',
  placeOfSupplyStateCode: '27',
  chargesGst: true,
  reverseCharge: false,
};

const lineArb = fc.record({
  amount: fc.bigInt({ min: 0n, max: 5_000_000_000n }),
  rate: fc.constantFrom(0, 25, 300, 500, 1200, 1800, 2800, 4000),
  cess: fc.constantFrom(0, 0, 0, 100, 1200),
});

function lines(specs: readonly { amount: bigint; rate: number; cess: number }[]): TaxableLine[] {
  return specs.map((s, i) => ({
    lineId: `l${i}`,
    amount: Money.of(s.amount, 'INR'),
    quantity: Quantity.of(1, 'pcs'),
    rateBasisPoints: s.rate,
    cessBasisPoints: s.cess,
    supplyType: 'taxable',
  }));
}

describe('GST on purchase documents (property, IndianGstCalculator)', () => {
  it('keeps line tax, breakup and totals consistent for any lines, states and reverse charge', () => {
    fc.assert(
      fc.property(
        fc.array(lineArb, { minLength: 1, maxLength: 20 }),
        fc.constantFrom('27', '29', '07'),
        fc.boolean(),
        (specs, supplier, reverseCharge) => {
          const context: TaxContext = { ...INTRA, supplierStateCode: supplier, reverseCharge };
          const computed = computeTaxes(calculator, context, lines(specs), 'INR');
          expect(computed.ok).toBe(true);
          if (!computed.ok) return;
          const totals = documentTotals(computed.value.lines, 'INR', reverseCharge);
          expect(
            checkTaxConsistency(computed.value.lines, computed.value.breakup, totals, reverseCharge)
              .ok,
          ).toBe(true);
          const heads = new Set(
            computed.value.breakup.filter((b) => !b.taxAmount.isZero()).map((b) => b.taxType),
          );
          if (supplier === '27') expect(heads.has('IGST')).toBe(false);
          else expect(heads.has('CGST') || heads.has('SGST')).toBe(false);
          const cgst = computed.value.breakup
            .filter((b) => b.taxType === 'CGST')
            .reduce((a, b) => a + b.taxAmount.amount, 0n);
          const sgst = computed.value.breakup
            .filter((b) => b.taxType === 'SGST')
            .reduce((a, b) => a + b.taxAmount.amount, 0n);
          expect(cgst).toBe(sgst);
          expect(totals.amountPayable.amount).toBe(
            reverseCharge ? totals.subtotal.amount : totals.total.amount,
          );
        },
      ),
    );
  });

  it('charges nothing when the vendor charges no GST and there is no reverse charge', () => {
    fc.assert(
      fc.property(fc.array(lineArb, { minLength: 1, maxLength: 10 }), (specs) => {
        const computed = computeTaxes(
          calculator,
          { ...INTRA, chargesGst: false },
          lines(specs),
          'INR',
        );
        expect(computed.ok && computed.value.lines.every((l) => l.taxAmount.isZero())).toBe(true);
        expect(computed.ok && computed.value.breakup).toEqual([]);
      }),
    );
  });
});

describe('tax helpers', () => {
  it('splits tax-inclusive amounts', () => {
    const computed = computeTaxes(
      calculator,
      INTRA,
      [{ ...lines([{ amount: 11_800n, rate: 1800, cess: 0 }])[0], inclusive: true } as TaxableLine],
      'INR',
    );
    expect(computed.ok && computed.value.lines[0]).toMatchObject({
      taxableAmount: Money.of(10_000, 'INR'),
      taxAmount: Money.of(1_800, 'INR'),
    });
  });

  it('needs state codes when tax applies and reports calculator errors', () => {
    const noState = computeTaxes(
      calculator,
      { ...INTRA, placeOfSupplyStateCode: null },
      lines([{ amount: 1n, rate: 1800, cess: 0 }]),
      'INR',
    );
    expect(!noState.ok && noState.error.code).toBe('PURCHASING_STATE_CODE_REQUIRED');
    const badState = computeTaxes(
      calculator,
      { ...INTRA, supplierStateCode: '99' },
      lines([{ amount: 1n, rate: 1800, cess: 0 }]),
      'INR',
    );
    expect(badState.ok).toBe(false);
    expect(computeTaxes(calculator, INTRA, [], 'INR')).toEqual({
      ok: true,
      value: { lines: [], breakup: [] },
    });
  });

  it('resolves the context from the vendor and the business profile', async () => {
    const profiles = new InMemoryBusinessProfiles();
    profiles.set(ORG, { stateCode: '27', defaultLocationId: null });
    const registered = aVendor({
      gstTreatment: 'registered',
      gstin: buildGstin('29', 'AAPFU0939F'),
    });
    const context = await resolveTaxContext(profiles, ORG, registered, { reverseCharge: false });
    expect(context).toEqual({
      ok: true,
      value: {
        supplierStateCode: '29',
        placeOfSupplyStateCode: '27',
        chargesGst: true,
        reverseCharge: false,
      },
    });
    const noVendor = await resolveTaxContext(profiles, ORG, null, {
      reverseCharge: false,
      chargesGstWithoutVendor: true,
    });
    expect(noVendor.ok && noVendor.value).toMatchObject({
      supplierStateCode: '27',
      chargesGst: true,
    });
    const unknownOrg = await resolveTaxContext(
      profiles,
      asId('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
      null,
      { reverseCharge: true },
    );
    expect(!unknownOrg.ok && unknownOrg.error.code).toBe('PURCHASING_STATE_CODE_REQUIRED');
    const untaxed = await resolveTaxContext(
      profiles,
      asId('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
      null,
      { reverseCharge: false },
    );
    expect(untaxed.ok && untaxed.value.chargesGst).toBe(false);
  });
});
