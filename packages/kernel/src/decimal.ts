/**
 * Exact decimal helpers on bigint. No floating point touches money anywhere in the system.
 */
export type RoundingMode = 'HALF_UP' | 'HALF_DOWN' | 'HALF_EVEN' | 'UP' | 'DOWN' | 'CEIL' | 'FLOOR';

export const ROUNDING_MODES: readonly RoundingMode[] = [
  'HALF_UP',
  'HALF_DOWN',
  'HALF_EVEN',
  'UP',
  'DOWN',
  'CEIL',
  'FLOOR',
];

export function pow10(n: number): bigint {
  if (n < 0 || !Number.isInteger(n))
    throw new RangeError(`pow10 expects a non-negative integer, got ${n}`);
  return 10n ** BigInt(n);
}

export function absBig(value: bigint): bigint {
  return value < 0n ? -value : value;
}

/**
 * Integer division with an explicit rounding mode. HALF_UP rounds half away from zero (commercial rounding),
 * HALF_EVEN is banker's rounding, CEIL/FLOOR are directional, UP/DOWN are away-from/toward zero.
 */
export function divideRounded(numerator: bigint, denominator: bigint, mode: RoundingMode): bigint {
  if (denominator === 0n) throw new RangeError('Division by zero');
  let n = numerator;
  let d = denominator;
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const quotient = n / d;
  const remainder = n % d;
  if (remainder === 0n) return quotient;
  const negative = n < 0n;
  const twice = absBig(remainder) * 2n;
  const awayFromZero = negative ? quotient - 1n : quotient + 1n;
  const towardZero = quotient;
  switch (mode) {
    case 'DOWN':
      return towardZero;
    case 'UP':
      return awayFromZero;
    case 'FLOOR':
      return negative ? awayFromZero : towardZero;
    case 'CEIL':
      return negative ? towardZero : awayFromZero;
    case 'HALF_UP':
      return twice >= d ? awayFromZero : towardZero;
    case 'HALF_DOWN':
      return twice > d ? awayFromZero : towardZero;
    case 'HALF_EVEN':
      if (twice > d) return awayFromZero;
      if (twice < d) return towardZero;
      return quotient % 2n === 0n ? towardZero : awayFromZero;
  }
}

export interface ParsedDecimal {
  /** The number with the decimal point removed, as an integer. */
  readonly unscaled: bigint;
  /** Number of fractional digits present in the input. */
  readonly scale: number;
}

const DECIMAL_PATTERN = /^([+-])?(\d+)?(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;

/** Parses "123.45", "-0.5", "1e-3", 12.5 into an exact unscaled bigint and scale. Returns null when invalid. */
export function parseDecimal(input: string | number | bigint): ParsedDecimal | null {
  if (typeof input === 'bigint') return { unscaled: input, scale: 0 };
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return parseDecimal(input.toString());
  }
  const text = input.trim().replace(/[_,\s]/g, '');
  const match = DECIMAL_PATTERN.exec(text);
  if (!match) return null;
  const [, sign, intPart = '', fracPart = '', exp = '0'] = match;
  if (intPart === '' && fracPart === '') return null;
  let digits = `${intPart}${fracPart}`;
  let scale = fracPart.length - Number(exp);
  if (scale < 0) {
    digits = `${digits}${'0'.repeat(-scale)}`;
    scale = 0;
  }
  const unscaled = BigInt(digits) * (sign === '-' ? -1n : 1n);
  return { unscaled, scale };
}

/** Rescales an unscaled value from `fromScale` to `toScale` with rounding when precision is lost. */
export function rescale(
  unscaled: bigint,
  fromScale: number,
  toScale: number,
  mode: RoundingMode,
): bigint {
  if (fromScale === toScale) return unscaled;
  if (fromScale < toScale) return unscaled * pow10(toScale - fromScale);
  return divideRounded(unscaled, pow10(fromScale - toScale), mode);
}

/** Formats an unscaled bigint with `scale` fractional digits: (12345n, 2) -> "123.45". */
export function formatUnscaled(unscaled: bigint, scale: number): string {
  const negative = unscaled < 0n;
  const digits = absBig(unscaled)
    .toString()
    .padStart(scale + 1, '0');
  const intPart = digits.slice(0, digits.length - scale);
  const fracPart = digits.slice(digits.length - scale);
  return `${negative ? '-' : ''}${intPart}${scale > 0 ? `.${fracPart}` : ''}`;
}

/**
 * Indian digit grouping: 1234567 -> "12,34,567". Western grouping: "1,234,567".
 * Hand-rolled so output is deterministic across JavaScript engines (Hermes, V8, Deno).
 */
export function groupDigits(integerDigits: string, style: 'indian' | 'western'): string {
  if (integerDigits.length <= 3) return integerDigits;
  const last3 = integerDigits.slice(-3);
  const rest = integerDigits.slice(0, -3);
  if (style === 'western') {
    return `${rest.replace(/\B(?=(\d{3})+(?!\d))/g, ',')},${last3}`;
  }
  return `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`;
}
