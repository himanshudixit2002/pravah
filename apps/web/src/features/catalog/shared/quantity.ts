import { formatUnscaled, groupDigits, parseDecimal, rescale } from '@pravah/kernel';

/**
 * Stock quantities travel as decimal strings in the product unit ("12.5" kg) with at most three
 * decimals, exactly what the inventory module's scaled integers hold. These helpers add and
 * format them without floating point.
 */
const SCALE = 3;
const INDIAN_LOCALE = /^(en|hi|bn|ta|te|mr|gu|kn|ml|pa|or)-IN$/i;

function scaled(value: string): bigint {
  const parsed = parseDecimal(value);
  if (parsed === null) throw new RangeError(`Not a quantity: ${value}`);
  return rescale(parsed.unscaled, parsed.scale, SCALE, 'HALF_UP');
}

/** "12.500" → "12.5", "3.000" → "3". */
export function trimQuantity(value: string): string {
  const text = formatUnscaled(scaled(value), SCALE);
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

/** The exact sum of decimal quantities, trimmed. */
export function sumQuantities(values: readonly string[]): string {
  const total = values.reduce((sum, value) => sum + scaled(value), 0n);
  return trimQuantity(formatUnscaled(total, SCALE));
}

/** -1, 0 or 1. */
export function compareQuantities(left: string, right: string): number {
  const a = scaled(left);
  const b = scaled(right);
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function isNegativeQuantity(value: string): boolean {
  return scaled(value) < 0n;
}

/** "125000.5" → "1,25,000.5" (Indian grouping for Indian locales, western otherwise). */
export function formatQuantity(value: string, locale: string): string {
  const text = trimQuantity(value);
  const negative = text.startsWith('-');
  const [integer = '0', fraction] = (negative ? text.slice(1) : text).split('.');
  const grouped = groupDigits(integer, INDIAN_LOCALE.test(locale) ? 'indian' : 'western');
  return `${negative ? '-' : ''}${grouped}${fraction ? `.${fraction}` : ''}`;
}
