import { err, ok, type Result } from '@pravah/kernel';
import { CatalogErrors } from './errors';
import { HSN_PATTERN, MAX_BASIS_POINTS, SAC_PATTERN, type ProductType } from './types';

/**
 * Tax facts frozen onto every document line: HSN (goods) or SAC (services) code, GST rate and
 * compensation cess in basis points, and whether the selling price already includes tax.
 */
export interface TaxProfile {
  readonly hsnSac: string | null;
  readonly taxRateBasisPoints: number;
  readonly cessBasisPoints: number;
  readonly isTaxInclusive: boolean;
}

export const ZERO_TAX: TaxProfile = {
  hsnSac: null,
  taxRateBasisPoints: 0,
  cessBasisPoints: 0,
  isTaxInclusive: false,
};

function isBasisPoints(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= MAX_BASIS_POINTS;
}

/**
 * Goods carry an HSN code (4, 6 or 8 digits, chapters 01-98); services a 6-digit SAC code in
 * chapter 99. The chapter check keeps a SAC code from passing as an HSN code.
 */
export function isValidHsnSac(code: string, type: ProductType): boolean {
  if (type === 'service') return SAC_PATTERN.test(code);
  return HSN_PATTERN.test(code) && !code.startsWith('99');
}

export function validateTax(input: TaxProfile, type: ProductType): Result<TaxProfile> {
  if (!isBasisPoints(input.taxRateBasisPoints)) {
    return err(CatalogErrors.InvalidTax({ field: 'taxRateBasisPoints' }));
  }
  if (!isBasisPoints(input.cessBasisPoints)) {
    return err(CatalogErrors.InvalidTax({ field: 'cessBasisPoints' }));
  }
  const hsnSac = input.hsnSac === null ? null : input.hsnSac.trim();
  if (hsnSac !== null && hsnSac.length > 0 && !isValidHsnSac(hsnSac, type)) {
    return err(CatalogErrors.InvalidTax({ field: 'hsnSac', value: hsnSac, type }));
  }
  return ok({
    hsnSac: hsnSac === null || hsnSac.length === 0 ? null : hsnSac,
    taxRateBasisPoints: input.taxRateBasisPoints,
    cessBasisPoints: input.cessBasisPoints,
    isTaxInclusive: input.isTaxInclusive,
  });
}

export function taxEquals(a: TaxProfile, b: TaxProfile): boolean {
  return (
    a.hsnSac === b.hsnSac &&
    a.taxRateBasisPoints === b.taxRateBasisPoints &&
    a.cessBasisPoints === b.cessBasisPoints &&
    a.isTaxInclusive === b.isTaxInclusive
  );
}
