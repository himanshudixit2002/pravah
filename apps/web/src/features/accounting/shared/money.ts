import { Money, type MoneyJson } from '@pravah/kernel';

/**
 * Minor-unit arithmetic for form drafts and view models. Amounts travel as integer strings
 * (`"12345"` = ₹123.45, CONVENTIONS §5) and are added as bigint, never as floats.
 */
const INTEGER = /^-?\d+$/;

export function isMinorUnits(value: unknown): value is string {
  return typeof value === 'string' && INTEGER.test(value);
}

/** Parses minor units; empty, null or malformed input counts as zero. */
export function toBigInt(value: string | null | undefined): bigint {
  return isMinorUnits(value) ? BigInt(value) : 0n;
}

export function sumMinor(values: readonly (string | null | undefined)[]): string {
  return values.reduce((total, value) => total + toBigInt(value), 0n).toString();
}

export function subtractMinor(a: string, b: string): string {
  return (toBigInt(a) - toBigInt(b)).toString();
}

export function negateMinor(value: string): string {
  return (-toBigInt(value)).toString();
}

export function absMinor(value: string): string {
  const amount = toBigInt(value);
  return (amount < 0n ? -amount : amount).toString();
}

export function isPositiveMinor(value: string | null | undefined): boolean {
  return toBigInt(value) > 0n;
}

export function isZeroMinor(value: string | null | undefined): boolean {
  return toBigInt(value) === 0n;
}

export function compareMinor(a: string, b: string): -1 | 0 | 1 {
  const left = toBigInt(a);
  const right = toBigInt(b);
  return left < right ? -1 : left > right ? 1 : 0;
}

export function money(amount: string, currency = 'INR'): MoneyJson {
  return { amount, currency };
}

/** Sums money values of one currency (the first value's, or `currency` when empty). */
export function sumMoney(values: readonly MoneyJson[], currency = 'INR'): MoneyJson {
  return money(sumMinor(values.map((value) => value.amount)), values[0]?.currency ?? currency);
}

/** Debit minus credit: the signed balance of an asset or expense account. */
export function netMoney(debit: MoneyJson, credit: MoneyJson): MoneyJson {
  return money(subtractMinor(debit.amount, credit.amount), debit.currency);
}

/**
 * A whole-percent change from `previous` to `current` with one decimal, or null when the previous
 * value is zero (no meaningful baseline). Computed in bigint, then scaled once for display.
 */
export function changePercent(current: string, previous: string): number | null {
  const base = toBigInt(previous);
  if (base === 0n) return null;
  const delta = toBigInt(current) - base;
  const magnitude = base < 0n ? -base : base;
  const tenths = (delta * 1000n) / magnitude;
  return Number(tenths) / 10;
}

/** Formats minor units for text (labels, toasts) through the kernel's `Money.format()`. */
export function formatMinor(amount: string, currency: string, locale: string): string {
  return Money.of(toBigInt(amount), currency).format({ locale });
}
