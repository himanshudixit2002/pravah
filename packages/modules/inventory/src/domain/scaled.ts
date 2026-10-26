import { divideRounded } from '@pravah/kernel';

/**
 * Exact arithmetic on scaled quantities (value x 1000, kernel `Quantity`) and minor-unit money.
 * Every rounding is HALF_UP and every split hands the remainder to the last part, so a value that
 * is issued in pieces sums back to exactly what was received. The SQL functions use the same
 * formulas (`app.inventory_share`, `app.inventory_value_of`, `app.inventory_unit_cost`).
 */
export const QUANTITY_FACTOR = 1000n;

/** Value of `quantityScaled` units at `unitCostMinor` per unit. */
export function valueOf(unitCostMinor: bigint, quantityScaled: bigint): bigint {
  return divideRounded(unitCostMinor * quantityScaled, QUANTITY_FACTOR, 'HALF_UP');
}

/**
 * The part of `value` that `part` of `whole` units carry. Taking all units returns the whole value
 * (no rounding drift), and the result never exceeds `value`.
 */
export function shareOf(value: bigint, part: bigint, whole: bigint): bigint {
  if (whole <= 0n || part <= 0n) return 0n;
  if (part >= whole) return value;
  return divideRounded(value * part, whole, 'HALF_UP');
}

/** Unit cost (minor units per whole unit) of `totalMinor` spread over `quantityScaled`. */
export function unitCostOf(totalMinor: bigint, quantityScaled: bigint): bigint {
  if (quantityScaled <= 0n) return 0n;
  return divideRounded(totalMinor * QUANTITY_FACTOR, quantityScaled, 'HALF_UP');
}

/**
 * Splits `total` across `parts` in proportion to their quantities. The shares always sum to `total`
 * because each one is taken from what is left (the last part takes the remainder).
 */
export function splitByQuantity(total: bigint, parts: readonly bigint[]): bigint[] {
  let remainingValue = total;
  let remainingQuantity = parts.reduce((a, b) => a + b, 0n);
  return parts.map((part) => {
    const share = shareOf(remainingValue, part, remainingQuantity);
    remainingValue -= share;
    remainingQuantity -= part;
    return share;
  });
}

export function sumOf(values: readonly bigint[]): bigint {
  return values.reduce((a, b) => a + b, 0n);
}

export function minOf(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

export function maxOf(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}

/** True when the scaled quantity is a whole number of units (serial numbers need that). */
export function isWholeUnits(quantityScaled: bigint): boolean {
  return quantityScaled % QUANTITY_FACTOR === 0n;
}
