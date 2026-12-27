import { Money, type MoneyJson } from '@pravah/kernel';

/**
 * Money helpers for the sales surfaces. Amounts stay kernel `Money` (bigint paise) end to end:
 * forms hold minor units as strings (what `MoneyInput` reports), contracts carry `MoneyJson`.
 */
export const DEFAULT_CURRENCY = 'INR';

export function moneyOf(json: MoneyJson): Money {
  return Money.fromJSON(json);
}

export function zeroMoney(currency: string = DEFAULT_CURRENCY): Money {
  return Money.zero(currency);
}

export function zeroJson(currency: string = DEFAULT_CURRENCY): MoneyJson {
  return { amount: '0', currency };
}

/** Minor units typed in a `MoneyInput` (`"12345"` = ₹123.45), or `null` when the field is empty. */
export function minorToMoney(minor: string | null, currency: string = DEFAULT_CURRENCY): Money {
  if (minor === null || !/^-?\d+$/.test(minor)) return Money.zero(currency);
  return Money.of(BigInt(minor), currency);
}

export function isPositiveMinor(minor: string | null): minor is string {
  return minor !== null && /^\d+$/.test(minor) && BigInt(minor) > 0n;
}

export function sumMoney(values: readonly Money[], currency: string = DEFAULT_CURRENCY): Money {
  return Money.sum(values, currency);
}

/** For `MoneyInput` values: minor units of a `MoneyJson`, `null` for zero when `blankZero`. */
export function minorOf(json: MoneyJson | Money, blankZero = false): string | null {
  const amount = json instanceof Money ? json.amount.toString() : json.amount;
  return blankZero && BigInt(amount) === 0n ? null : amount;
}
