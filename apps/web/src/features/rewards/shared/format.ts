import { Money, type MoneyJson } from '@pravah/kernel';

/**
 * Small, pure formatting and conversion helpers shared by the growth screens. Money always goes
 * through the kernel `Money`; rupee drafts typed by people become minor units without floats.
 */
export const BASIS_POINTS_PER_PERCENT = 100;

/** `1250` → `"12.5"` (basis points as a percentage, at most two decimals, no trailing zeros). */
export function basisPointsToPercent(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / BASIS_POINTS_PER_PERCENT);
  const fraction = Math.abs(basisPoints % BASIS_POINTS_PER_PERCENT);
  if (fraction === 0) return String(whole);
  const sign = basisPoints < 0 && whole === 0 ? '-' : '';
  return `${sign}${whole}.${String(fraction).padStart(2, '0').replace(/0$/, '')}`;
}

/** `"12.5"` → `1250`; null unless the text is a percentage with at most two decimals. */
export function percentToBasisPoints(text: string): number | null {
  const match = /^(\d{1,5})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const [, whole = '0', fraction = ''] = match;
  return Number(whole) * BASIS_POINTS_PER_PERCENT + Number(fraction.padEnd(2, '0'));
}

/** `20000` basis points → `"2"`, `10001` → `"1.0001"` (a points multiplier, shown as "2×"). */
export function basisPointsToMultiplier(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / 10_000);
  const fraction = basisPoints % 10_000;
  if (fraction === 0) return String(whole);
  return `${whole}.${String(fraction).padStart(4, '0').replace(/0+$/, '')}`;
}

/** `"2.5"` → `25000`; null unless a multiplier with at most four decimals. */
export function multiplierToBasisPoints(text: string): number | null {
  const match = /^(\d{1,3})(?:\.(\d{1,4}))?$/.exec(text.trim());
  if (!match) return null;
  const [, whole = '0', fraction = ''] = match;
  return Number(whole) * 10_000 + Number(fraction.padEnd(4, '0'));
}

/** Minor units → a rupee draft (`"150000"` → `"1500"`, `"12345"` → `"123.45"`). */
export function minorToRupees(minor: string): string {
  if (!/^\d+$/.test(minor)) return '';
  const value = BigInt(minor);
  const rupees = value / 100n;
  const paise = value % 100n;
  return paise === 0n ? rupees.toString() : `${rupees}.${paise.toString().padStart(2, '0')}`;
}

/** A rupee draft → minor units (`"1,500.5"` → `"150050"`); null when it is not an amount. */
export function rupeesToMinor(text: string): string | null {
  const cleaned = text.replace(/[,\s₹]/g, '');
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const [, rupees = '0', paise = ''] = match;
  return (BigInt(rupees) * 100n + BigInt(paise.padEnd(2, '0') || '0')).toString();
}

export function moneyOf(amount: string, currency: string): MoneyJson {
  return { amount, currency };
}

/** Formatted money for text (aria labels, chart tooltips); components render `<MoneyText>`. */
export function formatMoney(value: MoneyJson, locale: string, trimZeroFraction = true): string {
  return Money.fromJSON(value).format({ locale, trimZeroFraction });
}

/** `part / whole` in basis points (0 when the whole is zero), for rates and progress bars. */
export function ratioBasisPoints(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 10_000);
}

/** Spent against a budget in basis points (0-10000), from minor-unit strings. */
export function budgetUsedBasisPoints(spent: MoneyJson, budget: MoneyJson | null): number | null {
  if (budget === null) return null;
  const total = BigInt(budget.amount);
  if (total <= 0n) return null;
  const used = (BigInt(spent.amount) * 10_000n) / total;
  return Number(used > 10_000n ? 10_000n : used);
}
