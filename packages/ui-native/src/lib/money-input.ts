import { Currency, Money, type CurrencyCode } from '@pravah/kernel';

/**
 * Keeps only what a money field can hold: digits and a single decimal point, with at most
 * `minorUnits` fraction digits. Commas are Indian grouping separators, so they and any other
 * characters users paste are dropped.
 */
export function sanitizeMoneyText(raw: string, minorUnits: number): string {
  let out = '';
  let seenDot = false;
  let fractionDigits = 0;
  for (const ch of raw) {
    if (ch >= '0' && ch <= '9') {
      if (seenDot) {
        if (fractionDigits >= minorUnits) continue;
        fractionDigits += 1;
      }
      out += ch;
    } else if (ch === '.' && !seenDot && minorUnits > 0) {
      seenDot = true;
      out += '.';
    }
  }
  // "007" -> "7", but keep "0." and "0.5".
  const [intPart = '', frac] = out.split('.');
  const trimmedInt = intPart.replace(/^0+(?=\d)/, '');
  if (frac === undefined) return seenDot ? `${trimmedInt || '0'}.` : trimmedInt;
  return `${trimmedInt || '0'}.${frac}`;
}

/** Parses sanitized text into Money, or null when the field is empty. "12." reads as 12. */
export function parseMoneyText(text: string, currency: CurrencyCode = 'INR'): Money | null {
  const cur = Currency.get(currency);
  const clean = sanitizeMoneyText(text, cur.minorUnits);
  if (!/\d/.test(text)) return null;
  const normalized = clean.endsWith('.') ? clean.slice(0, -1) : clean;
  return Money.fromMajor(normalized, cur);
}

/** Text to show in the field for a given value. Whole amounts lose their ".00" so typing feels light. */
export function moneyToText(money: Money | null, trimZeroFraction = true): string {
  if (money === null) return '';
  const major = money.toMajorString();
  if (!trimZeroFraction) return major;
  const [intPart = '0', frac] = major.split('.');
  return frac !== undefined && /^0+$/.test(frac) ? intPart : major;
}
