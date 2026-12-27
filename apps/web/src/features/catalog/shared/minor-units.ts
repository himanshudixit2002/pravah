/**
 * Money in forms is held the way `MoneyInput` reports it: minor units in a string ("12345" is
 * ₹123.45) or `null` when empty. These helpers compare and convert such values exactly (BigInt),
 * so no floating point ever touches an amount.
 */
const MINOR_UNITS = /^-?\d+$/;

export interface MoneyValue {
  readonly amount: string;
  readonly currency: string;
}

export function isMinorUnits(value: string | null | undefined): value is string {
  return typeof value === 'string' && MINOR_UNITS.test(value);
}

/** -1, 0 or 1, like a comparator. Both values must be minor-unit strings. */
export function compareMinorUnits(left: string, right: string): number {
  const a = BigInt(left);
  const b = BigInt(right);
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** The contract money shape (`{ amount, currency }`) for a present amount, else `null`. */
export function toMoneyValue(minor: string | null, currency: string): MoneyValue | null {
  return isMinorUnits(minor) ? { amount: minor, currency } : null;
}

/** Smallest and largest of a list of minor-unit strings, or `null` for an empty list. */
export function minorUnitsRange(
  values: readonly string[],
): { readonly min: string; readonly max: string } | null {
  const first = values[0];
  if (first === undefined) return null;
  let min = first;
  let max = first;
  for (const value of values) {
    if (compareMinorUnits(value, min) < 0) min = value;
    if (compareMinorUnits(value, max) > 0) max = value;
  }
  return { min, max };
}
