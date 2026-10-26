import fc from 'fast-check';
import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  MAX_PRICE_MINOR_UNITS,
  applyPercent,
  priceForQuantity,
  pricingEquals,
  validatePricing,
} from './pricing';
import { aPricing } from './testing/fixtures';

const inr = (major: string) => Money.fromMajor(major, 'INR');

describe('validatePricing', () => {
  it('accepts selling at or below MRP and normalises the currency code', () => {
    const result = validatePricing(aPricing({ currency: 'inr' }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.currency).toBe('INR');
    expect(validatePricing(aPricing({ mrp: inr('100') })).ok).toBe(true);
    expect(validatePricing(aPricing({ mrp: null, cost: null })).ok).toBe(true);
  });

  it('rejects selling above MRP, negatives and currency mismatches', () => {
    const above = validatePricing(aPricing({ selling: inr('121') }));
    expect(above.ok).toBe(false);
    if (!above.ok) expect(above.error.code).toBe('CATALOG_SELLING_ABOVE_MRP');
    expect(validatePricing(aPricing({ selling: inr('-1'), mrp: null })).ok).toBe(false);
    expect(validatePricing(aPricing({ cost: inr('-1') })).ok).toBe(false);
    const mismatch = validatePricing(aPricing({ cost: Money.fromMajor('1', 'USD') }));
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.error.code).toBe('CATALOG_INVALID_PRICING');
  });

  it('keeps every amount exact as a JSON number (at most 2^53 - 1 minor units)', () => {
    const largest = Money.of(MAX_PRICE_MINOR_UNITS, 'INR');
    expect(validatePricing(aPricing({ selling: largest, mrp: null, cost: null })).ok).toBe(true);
    const beyond = Money.of(MAX_PRICE_MINOR_UNITS + 1n, 'INR');
    for (const pricing of [
      aPricing({ selling: beyond, mrp: null }),
      aPricing({ mrp: null, cost: beyond }),
      aPricing({ mrp: null, wholesaleTiers: [{ minQuantity: 2, price: beyond }] }),
    ]) {
      expect(validatePricing(pricing)).toMatchObject({
        ok: false,
        error: { code: 'CATALOG_INVALID_PRICING', details: { reason: 'amount too large' } },
      });
    }
  });

  it('requires wholesale tiers to increase in quantity and stay under MRP', () => {
    const ok = validatePricing(
      aPricing({
        wholesaleTiers: [
          { minQuantity: 10, price: inr('95') },
          { minQuantity: 50, price: inr('90') },
        ],
      }),
    );
    expect(ok.ok).toBe(true);
    expect(
      validatePricing(
        aPricing({
          wholesaleTiers: [
            { minQuantity: 50, price: inr('95') },
            { minQuantity: 10, price: inr('90') },
          ],
        }),
      ).ok,
    ).toBe(false);
    expect(
      validatePricing(aPricing({ wholesaleTiers: [{ minQuantity: 1.5, price: inr('95') }] })).ok,
    ).toBe(false);
    // a quantity must survive the JSON round trip exactly, like the amounts
    expect(
      validatePricing(
        aPricing({ wholesaleTiers: [{ minQuantity: Number.MAX_SAFE_INTEGER, price: inr('95') }] }),
      ).ok,
    ).toBe(true);
    expect(
      validatePricing(aPricing({ wholesaleTiers: [{ minQuantity: 2 ** 53, price: inr('95') }] }))
        .ok,
    ).toBe(false);
    expect(
      validatePricing(aPricing({ wholesaleTiers: [{ minQuantity: 0, price: inr('95') }] })).ok,
    ).toBe(false);
    expect(
      validatePricing(aPricing({ wholesaleTiers: [{ minQuantity: 5, price: inr('-5') }] })).ok,
    ).toBe(false);
    const aboveMrp = validatePricing(
      aPricing({ wholesaleTiers: [{ minQuantity: 5, price: inr('500') }] }),
    );
    expect(!aboveMrp.ok && aboveMrp.error.code).toBe('CATALOG_SELLING_ABOVE_MRP');
    const tiers = Array.from({ length: 11 }, (_, i) => ({
      minQuantity: i + 1,
      price: inr('90'),
    }));
    expect(validatePricing(aPricing({ wholesaleTiers: tiers })).ok).toBe(false);
  });

  it('never accepts a selling price above a set MRP (property)', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10_000_000n }),
        fc.bigInt({ min: 0n, max: 10_000_000n }),
        (sellingMinor, mrpMinor) => {
          const result = validatePricing(
            aPricing({
              selling: Money.of(sellingMinor, 'INR'),
              mrp: Money.of(mrpMinor, 'INR'),
              cost: null,
            }),
          );
          return result.ok === sellingMinor <= mrpMinor;
        },
      ),
    );
  });
});

describe('pricing helpers', () => {
  it('pricingEquals compares amounts, nulls and tiers', () => {
    expect(pricingEquals(aPricing(), aPricing())).toBe(true);
    expect(pricingEquals(aPricing(), aPricing({ mrp: null }))).toBe(false);
    expect(pricingEquals(aPricing({ mrp: null }), aPricing({ mrp: null }))).toBe(true);
    expect(
      pricingEquals(
        aPricing({ wholesaleTiers: [{ minQuantity: 5, price: inr('90') }] }),
        aPricing({ wholesaleTiers: [{ minQuantity: 5, price: inr('91') }] }),
      ),
    ).toBe(false);
  });

  it('priceForQuantity picks the best applicable tier', () => {
    const pricing = aPricing({
      wholesaleTiers: [
        { minQuantity: 10, price: inr('95') },
        { minQuantity: 50, price: inr('90') },
      ],
    });
    expect(priceForQuantity(pricing, 1).toMajorString()).toBe('100.00');
    expect(priceForQuantity(pricing, 10).toMajorString()).toBe('95.00');
    expect(priceForQuantity(pricing, 500).toMajorString()).toBe('90.00');
  });

  it('applyPercent raises, lowers and rounds to the rupee on request', () => {
    expect(applyPercent(inr('100'), 10)).toEqual({ ok: true, value: inr('110') });
    expect(applyPercent(inr('100'), '-5')).toEqual({ ok: true, value: inr('95') });
    expect(applyPercent(inr('99.99'), '12.5', 'rupee')).toEqual({ ok: true, value: inr('112') });
    expect(applyPercent(inr('100'), '0.333')).toEqual({ ok: true, value: inr('100.33') });
    expect(applyPercent(inr('100'), -100)).toEqual({ ok: true, value: inr('0') });
    expect(applyPercent(inr('100'), -101).ok).toBe(false);
    expect(applyPercent(inr('100'), 'abc').ok).toBe(false);
  });
});
