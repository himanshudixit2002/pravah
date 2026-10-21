import { Money } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { allocateByWeights } from './allocation';
import { Gstin, gstinCheckDigit } from './gstin';
import { isIsoDate, nextDay, previousDay, toGstnDate, toIsoDate } from './iso-date';
import {
  applyHeadRate,
  basisPointsToPercent,
  headRate,
  impliedRateBasisPoints,
  isStandardGstRate,
  nearestStandardGstRate,
  rateInBasisPoints,
  ratePercentString,
} from './rates';
import {
  isExportPlaceOfSupply,
  isIndianStateCode,
  isInterStateSupply,
  isPlaceOfSupplyCode,
  stateName,
} from './state-codes';
import { TaxPeriod } from './tax-period';
import { compareTaxTypes, isSupplyType, isTaxType } from './tax-types';

describe('allocateByWeights', () => {
  it('shares without losing a paisa and favours the largest remainders', () => {
    const shares = allocateByWeights(Money.of(100, 'INR'), [1n, 1n, 1n]);
    expect(shares.map((s) => s.amount)).toEqual([34n, 33n, 33n]);
    expect(allocateByWeights(Money.of(7, 'INR'), [0n, 0n]).map((s) => s.amount)).toEqual([4n, 3n]);
    expect(allocateByWeights(Money.of(-7, 'INR'), [2n, 1n]).map((s) => s.amount)).toEqual([
      -5n,
      -2n,
    ]);
    expect(allocateByWeights(Money.of(5, 'INR'), [])).toEqual([]);
    expect(() => allocateByWeights(Money.of(5, 'INR'), [-1n])).toThrow(RangeError);
  });

  it('always sums back to the total (property)', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: -(10n ** 12n), max: 10n ** 12n }),
        fc.array(fc.bigInt({ min: 0n, max: 10n ** 9n }), { minLength: 1, maxLength: 12 }),
        (total, weights) => {
          const shares = allocateByWeights(Money.of(total, 'INR'), weights);
          expect(shares.reduce((a, s) => a + s.amount, 0n)).toBe(total);
          expect(shares).toHaveLength(weights.length);
        },
      ),
    );
  });
});

describe('Gstin', () => {
  it('validates format, state code and check digit', () => {
    const valid = Gstin.build('27', 'AAPFU0939F');
    expect(valid.stateCode).toBe('27');
    expect(valid.pan).toBe('AAPFU0939F');
    expect(Gstin.isValid(valid.value)).toBe(true);
    expect(Gstin.create(valid.value.toLowerCase()).ok).toBe(true);
    expect(Gstin.create('27AAPFU0939F1Z0').ok).toBe(false);
    expect(Gstin.create('99AAPFU0939F1ZV').ok).toBe(false);
    expect(Gstin.create('not-a-gstin').ok).toBe(false);
    expect(() => Gstin.unsafe('nope')).toThrow(RangeError);
    expect(valid.equals(Gstin.unsafe(valid.value))).toBe(true);
    expect(valid.toJSON()).toBe(valid.value);
    expect(`${valid}`).toBe(valid.value);
    expect(gstinCheckDigit('27AAPFU0939F1Z')).toBe(valid.value.charAt(14));
  });
});

describe('iso-date', () => {
  it('validates, shifts and formats dates', () => {
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate(20260101)).toBe(false);
    expect(nextDay('2025-09-21')).toBe('2025-09-22');
    expect(nextDay('2024-02-28')).toBe('2024-02-29');
    expect(previousDay('2026-01-01')).toBe('2025-12-31');
    // 30 April 23:30 IST is 1 May in UTC-less terms only if read in IST.
    expect(toIsoDate(new Date('2026-04-30T18:30:00.000Z'))).toBe('2026-05-01');
    expect(toIsoDate(new Date('2026-04-30T18:29:59.000Z'))).toBe('2026-04-30');
    expect(toIsoDate(new Date('2026-04-30T18:30:00.000Z'), 'UTC')).toBe('2026-04-30');
    expect(toGstnDate(new Date('2026-04-15T10:00:00.000Z'))).toBe('15-04-2026');
  });
});

describe('rates', () => {
  it('formats and applies head rates exactly', () => {
    expect(ratePercentString(headRate(1800n))).toBe('18');
    expect(ratePercentString(headRate(1800n, 2n))).toBe('9');
    expect(ratePercentString(headRate(25n, 2n))).toBe('0.125');
    expect(ratePercentString(headRate(0n))).toBe('0');
    expect(rateInBasisPoints(headRate(25n, 2n))).toBe(12n);
    expect(basisPointsToPercent(250n)).toBe('2.5');
    expect(applyHeadRate(10_000n, headRate(1800n, 2n))).toBe(900n);
    expect(applyHeadRate(100_000n, headRate(25n, 2n))).toBe(125n);
    expect(isStandardGstRate(1200n)).toBe(true);
    expect(isStandardGstRate(1000n)).toBe(false);
    expect(nearestStandardGstRate(24n)).toBe(25n);
    expect(nearestStandardGstRate(1000n)).toBe(1200n);
    expect(nearestStandardGstRate(850n)).toBe(500n);
    expect(impliedRateBasisPoints(10_000n, 1800n)).toBe(1800n);
    expect(impliedRateBasisPoints(0n, 1n)).toBe(0n);
  });
});

describe('state codes', () => {
  it('knows the states, the export code and other territory', () => {
    expect(isIndianStateCode('27')).toBe(true);
    expect(isIndianStateCode('96')).toBe(false);
    expect(isIndianStateCode(27)).toBe(false);
    expect(isPlaceOfSupplyCode('96')).toBe(true);
    expect(isPlaceOfSupplyCode('97')).toBe(true);
    expect(isPlaceOfSupplyCode('00')).toBe(false);
    expect(stateName('29')).toBe('Karnataka');
    expect(stateName('00')).toBeNull();
    expect(isExportPlaceOfSupply('96')).toBe(true);
    expect(isInterStateSupply('27', '27')).toBe(false);
    expect(isInterStateSupply('27', '96')).toBe(true);
  });
});

describe('TaxPeriod', () => {
  it('parses, formats and navigates months', () => {
    const april = TaxPeriod.unsafe('2026-04');
    expect(april.toString()).toBe('2026-04');
    expect(april.toJSON()).toBe('2026-04');
    expect(april.toGstnCode()).toBe('042026');
    expect(april.fiscalYear()).toBe('2026-27');
    expect(TaxPeriod.unsafe('2026-03').fiscalYear()).toBe('2025-26');
    expect(TaxPeriod.unsafe('2026-12').next().toString()).toBe('2027-01');
    expect(TaxPeriod.unsafe('2026-01').previous().toString()).toBe('2025-12');
    expect(april.next().previous().equals(april)).toBe(true);
    expect(april.compare(april.next())).toBe(-1);
    expect(april.next().compare(april)).toBe(1);
    expect(TaxPeriod.create('2026-13').ok).toBe(false);
    expect(TaxPeriod.create('April').ok).toBe(false);
    expect(() => TaxPeriod.unsafe('x')).toThrow(RangeError);
    expect(() => TaxPeriod.of(2026, 13)).toThrow(RangeError);
    expect(TaxPeriod.of(2026, 4).equals(april)).toBe(true);
    expect(TaxPeriod.fromIso('2026-04-30T18:30:00.000Z').toString()).toBe('2026-05');
    expect(TaxPeriod.fromIso('2026-04-30T18:30:00.000Z', 'UTC').toString()).toBe('2026-04');
  });
});

describe('tax types', () => {
  it('guards and orders tax heads', () => {
    expect(isTaxType('CGST')).toBe(true);
    expect(isTaxType('GST')).toBe(false);
    expect(isSupplyType('exempt')).toBe(true);
    expect(isSupplyType('free')).toBe(false);
    expect(compareTaxTypes('CGST', 'CESS')).toBeLessThan(0);
    expect(compareTaxTypes('NONE', 'IGST')).toBeGreaterThan(0);
  });
});
