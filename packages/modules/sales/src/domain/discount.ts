import { Money, Percentage, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { SalesErrors } from './errors';

/**
 * A price reduction agreed before supply (ADR-0012): a percentage of the base or a flat amount.
 * Pre-supply discounts reduce the taxable value line by line (CGST Act s.15(3)).
 */
export type Discount =
  | { readonly kind: 'percent'; readonly basisPoints: bigint }
  | { readonly kind: 'flat'; readonly amount: Money };

export const MAX_DISCOUNT_BASIS_POINTS = 10_000n;

export function percentDiscount(basisPoints: bigint | number): Discount {
  return { kind: 'percent', basisPoints: BigInt(basisPoints) };
}

export function flatDiscount(amount: Money): Discount {
  return { kind: 'flat', amount };
}

/** Rejects negative or above-100% percentages and negative flat amounts. */
export function validateDiscount(discount: Discount): Result<Discount, DomainError> {
  if (discount.kind === 'percent') {
    if (discount.basisPoints < 0n || discount.basisPoints > MAX_DISCOUNT_BASIS_POINTS) {
      return err(SalesErrors.DiscountInvalid({ reason: 'percentage must be between 0 and 100' }));
    }
    return ok(discount);
  }
  if (discount.amount.isNegative()) {
    return err(SalesErrors.DiscountInvalid({ reason: 'flat discount cannot be negative' }));
  }
  return ok(discount);
}

/**
 * The amount the discount takes off `base` (half-up to the paisa). A flat discount above the base is
 * refused rather than clamped: silently giving away less than the cashier typed would be a surprise.
 */
export function discountAmount(discount: Discount | null, base: Money): Result<Money, DomainError> {
  if (discount === null) return ok(Money.zero(base.currency));
  const valid = validateDiscount(discount);
  if (!valid.ok) return valid;
  if (discount.kind === 'percent') {
    return ok(base.percentage(Percentage.fromBasisPoints(discount.basisPoints)));
  }
  if (!discount.amount.currency.equals(base.currency)) {
    return err(SalesErrors.CurrencyMismatch({ discount: discount.amount.currency.code }));
  }
  if (discount.amount.greaterThan(base)) {
    return err(
      SalesErrors.DiscountInvalid({
        reason: 'discount exceeds the amount',
        discount: discount.amount.toJSON(),
        base: base.toJSON(),
      }),
    );
  }
  return ok(discount.amount);
}

export interface DiscountJson {
  readonly kind: 'percent' | 'flat';
  /** Basis points for percentages, minor units for flat amounts, as an integer string. */
  readonly value: string;
  readonly currency?: string | undefined;
}

export function discountToJson(discount: Discount | null): DiscountJson | null {
  if (discount === null) return null;
  return discount.kind === 'percent'
    ? { kind: 'percent', value: discount.basisPoints.toString() }
    : {
        kind: 'flat',
        value: discount.amount.amount.toString(),
        currency: discount.amount.currency.code,
      };
}

export function discountFromJson(json: DiscountJson | null, currency: string): Discount | null {
  if (json === null) return null;
  return json.kind === 'percent'
    ? percentDiscount(BigInt(json.value))
    : flatDiscount(Money.of(BigInt(json.value), json.currency ?? currency));
}
