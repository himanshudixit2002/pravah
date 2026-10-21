import { Money, Quantity } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { TaxErrors } from './errors';
import { IndianGstCalculator } from './indian-gst-calculator';
import { NoTaxCalculator } from './no-tax-calculator';
import { TaxRegimeRegistry, normalizeCountryCode } from './tax-regime-registry';

describe('TaxRegimeRegistry', () => {
  it('registers once per country, caches instances and rejects unknown countries', () => {
    const registry = new TaxRegimeRegistry();
    expect(registry.register('in', () => new IndianGstCalculator())).toEqual({
      ok: true,
      value: undefined,
    });
    const again = registry.register('IN', () => new IndianGstCalculator());
    expect(!again.ok && again.error.code).toBe(TaxErrors.RegimeAlreadyRegistered.code);
    expect(registry.has(' in ')).toBe(true);
    expect(registry.countries()).toEqual(['IN']);
    const first = registry.forCountry('IN');
    const second = registry.forCountry('in');
    expect(first.ok && second.ok && first.value === second.value).toBe(true);
    expect(first.ok && first.value.countryCode).toBe('IN');
    const missing = registry.forCountry('AE');
    expect(!missing.ok && missing.error.code).toBe(TaxErrors.RegimeNotRegistered.code);
    expect(normalizeCountryCode(' ae')).toBe('AE');
  });

  it('extends to a new regime without touching existing code and can be overridden', () => {
    const registry = new TaxRegimeRegistry();
    registry.register('IN', () => new IndianGstCalculator());
    registry.register('AE', () => new NoTaxCalculator('AE'));
    const ae = registry.forCountry('AE');
    expect(ae.ok && ae.value.countryCode).toBe('AE');
    registry.override('AE', () => new NoTaxCalculator('AE-v2'));
    const replaced = registry.forCountry('AE');
    expect(replaced.ok && replaced.value.countryCode).toBe('AE-v2');
    expect(registry.countries()).toEqual(['AE', 'IN']);
  });
});

describe('NoTaxCalculator', () => {
  it('charges nothing, keeps prices as taxable values and rounds the total', () => {
    const calc = new NoTaxCalculator();
    const result = calc.calculate({
      supplierStateCode: '27',
      placeOfSupplyStateCode: '29',
      isComposition: false,
      reverseCharge: false,
      rounding: 'line',
      lines: [
        {
          lineId: 'a',
          taxableAmountOrPrice: Money.of(10_049, 'INR'),
          quantity: Quantity.of(1),
          rateBasisPoints: 1800n,
          cessBasisPoints: 0n,
          isInclusive: true,
          supplyType: 'taxable',
          hsnSac: '0902',
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(calc.countryCode).toBe('XX');
    expect(result.value.lines[0]).toMatchObject({
      taxableAmount: Money.of(10_049, 'INR'),
      taxes: [],
      hsnSac: '0902',
    });
    expect(result.value.breakup).toEqual([]);
    expect(result.value.isInterState).toBe(true);
    expect(result.value.grandTotal.amount).toBe(10_000n);
    expect(result.value.roundOff.amount).toBe(-49n);
    expect(result.value.totalInWords).toBe('Rupees One Hundred Only');
    const unrounded = calc.calculate({
      supplierStateCode: '27',
      placeOfSupplyStateCode: '27',
      isComposition: false,
      reverseCharge: false,
      rounding: 'invoice',
      roundTotal: false,
      locale: 'hi',
      lines: [],
    });
    expect(unrounded.ok && unrounded.value.grandTotal.isZero()).toBe(true);
    expect(unrounded.ok && unrounded.value.totalInWords).toBe('शून्य रुपये मात्र');
    const invalid = calc.calculate({
      supplierStateCode: '00',
      placeOfSupplyStateCode: '27',
      isComposition: false,
      reverseCharge: false,
      rounding: 'line',
      lines: [],
    });
    expect(invalid.ok).toBe(false);
  });
});
