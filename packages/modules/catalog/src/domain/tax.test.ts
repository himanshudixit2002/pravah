import { describe, expect, it } from 'vitest';
import { ZERO_TAX, isValidHsnSac, taxEquals, validateTax } from './tax';

describe('validateTax', () => {
  it('accepts GST slabs with an HSN code for goods and a SAC code for services', () => {
    const goods = validateTax(
      { ...ZERO_TAX, hsnSac: ' 0902 ', taxRateBasisPoints: 500 },
      'product',
    );
    expect(goods).toEqual({
      ok: true,
      value: { hsnSac: '0902', taxRateBasisPoints: 500, cessBasisPoints: 0, isTaxInclusive: false },
    });
    expect(validateTax({ ...ZERO_TAX, hsnSac: '998314' }, 'service').ok).toBe(true);
    expect(validateTax({ ...ZERO_TAX, hsnSac: '' }, 'service')).toEqual({
      ok: true,
      value: ZERO_TAX,
    });
  });

  it('rejects codes of the wrong kind and rates outside 0..100%', () => {
    const sacForGoods = validateTax({ ...ZERO_TAX, hsnSac: '998314' }, 'product');
    expect(sacForGoods.ok).toBe(false);
    if (!sacForGoods.ok) expect(sacForGoods.error.code).toBe('CATALOG_INVALID_TAX');
    expect(validateTax({ ...ZERO_TAX, hsnSac: '0902' }, 'service').ok).toBe(false);
    expect(validateTax({ ...ZERO_TAX, hsnSac: '09021' }, 'product').ok).toBe(false);
    expect(validateTax({ ...ZERO_TAX, taxRateBasisPoints: 10_001 }, 'product').ok).toBe(false);
    expect(validateTax({ ...ZERO_TAX, taxRateBasisPoints: -1 }, 'product').ok).toBe(false);
    expect(validateTax({ ...ZERO_TAX, taxRateBasisPoints: 1.5 }, 'product').ok).toBe(false);
    expect(validateTax({ ...ZERO_TAX, cessBasisPoints: 20_000 }, 'product').ok).toBe(false);
  });

  it('isValidHsnSac covers 4, 6 and 8 digit HSN codes', () => {
    expect(isValidHsnSac('0902', 'product')).toBe(true);
    expect(isValidHsnSac('090210', 'product')).toBe(true);
    expect(isValidHsnSac('09021010', 'product')).toBe(true);
    expect(isValidHsnSac('090', 'product')).toBe(false);
    expect(isValidHsnSac('99', 'service')).toBe(false);
  });

  it('taxEquals compares every field', () => {
    expect(taxEquals(ZERO_TAX, { ...ZERO_TAX })).toBe(true);
    expect(taxEquals(ZERO_TAX, { ...ZERO_TAX, isTaxInclusive: true })).toBe(false);
    expect(taxEquals(ZERO_TAX, { ...ZERO_TAX, hsnSac: '0902' })).toBe(false);
  });
});
