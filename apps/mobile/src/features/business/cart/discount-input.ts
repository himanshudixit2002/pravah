import { Money, Percentage } from '@pravah/kernel';
import { type CartDiscount } from './cart';

export type DiscountMode = 'none' | 'percent' | 'flat';

/** What the discount editor shows for an existing discount. */
export function discountToInput(discount: CartDiscount | null): {
  readonly mode: DiscountMode;
  readonly text: string;
} {
  if (discount === null) return { mode: 'none', text: '' };
  if (discount.kind === 'percent') {
    return {
      mode: 'percent',
      text: Percentage.fromBasisPoints(discount.basisPoints).toDecimalString(),
    };
  }
  return { mode: 'flat', text: discount.amount.toMajorString() };
}

/**
 * Parses the editor's text: a percentage with up to two decimals (12.5 -> 1250 bp) between 0 and
 * 100, or a rupee amount with up to two decimals. `'invalid'` when the text is neither; `null`
 * for no discount. Never goes through floating point.
 */
export function parseDiscountInput(
  mode: DiscountMode,
  text: string,
  currency: string,
): CartDiscount | null | 'invalid' {
  if (mode === 'none') return null;
  const trimmed = text.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return 'invalid';
  if (mode === 'percent') {
    const basisPoints = Number(Percentage.of(trimmed).basisPoints);
    return basisPoints <= 10_000 ? { kind: 'percent', basisPoints } : 'invalid';
  }
  return { kind: 'flat', amount: Money.fromMajor(trimmed, currency) };
}

/** "10%" or "₹50.00" for a line's caption. */
export function describeDiscount(discount: CartDiscount, locale: string): string {
  return discount.kind === 'percent'
    ? Percentage.fromBasisPoints(discount.basisPoints).toString()
    : discount.amount.format({ locale });
}
