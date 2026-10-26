import { err, ok, parseDecimal, type Money, type Result, type RoundingMode } from '@pravah/kernel';
import { CatalogErrors } from './errors';
import { CATALOG_LIMITS } from './types';

/** Wholesale price that applies from `minQuantity` units of one variant on a single line. */
export interface PriceTier {
  readonly minQuantity: number;
  readonly price: Money;
}

export interface Pricing {
  readonly currency: string;
  /** Maximum retail price printed on the pack; null for services and unpriced goods. */
  readonly mrp: Money | null;
  readonly selling: Money;
  readonly cost: Money | null;
  readonly wholesaleTiers: readonly PriceTier[];
}

export const PRICE_FIELDS = ['selling', 'mrp', 'cost'] as const;
export type PriceField = (typeof PRICE_FIELDS)[number];

export const PRICE_ROUNDINGS = ['none', 'rupee'] as const;
export type PriceRounding = (typeof PRICE_ROUNDINGS)[number];

/**
 * Largest amount in minor units a price may hold: prices travel to the database and back as JSON
 * numbers, which are exact only up to 2^53 - 1 (the SQL columns carry the same check).
 */
export const MAX_PRICE_MINOR_UNITS = BigInt(Number.MAX_SAFE_INTEGER);

function sameCurrency(money: Money | null, currency: string): boolean {
  return money === null || money.currency.code === currency;
}

function tooLarge(money: Money | null): boolean {
  return money !== null && money.amount > MAX_PRICE_MINOR_UNITS;
}

/**
 * Prices are non-negative, share one currency, selling ≤ MRP when an MRP is set, and wholesale tiers
 * are strictly increasing in quantity with prices that never exceed the MRP either.
 */
export function validatePricing(input: Pricing): Result<Pricing> {
  const currency = input.currency.toUpperCase();
  if (
    !sameCurrency(input.mrp, currency) ||
    !sameCurrency(input.selling, currency) ||
    !sameCurrency(input.cost, currency) ||
    input.wholesaleTiers.some((t) => !sameCurrency(t.price, currency))
  ) {
    return err(CatalogErrors.InvalidPricing({ reason: 'currency mismatch', currency }));
  }
  if (input.selling.isNegative() || input.mrp?.isNegative() || input.cost?.isNegative()) {
    return err(CatalogErrors.InvalidPricing({ reason: 'negative price' }));
  }
  if (
    [input.selling, input.mrp, input.cost, ...input.wholesaleTiers.map((t) => t.price)].some(
      tooLarge,
    )
  ) {
    return err(CatalogErrors.InvalidPricing({ reason: 'amount too large' }));
  }
  if (input.mrp !== null && input.selling.greaterThan(input.mrp)) {
    return err(
      CatalogErrors.SellingAboveMrp({
        selling: input.selling.toJSON(),
        mrp: input.mrp.toJSON(),
      }),
    );
  }
  if (input.wholesaleTiers.length > CATALOG_LIMITS.maxPriceTiers) {
    return err(CatalogErrors.InvalidPricing({ reason: 'too many tiers' }));
  }
  let previous = 0;
  for (const tier of input.wholesaleTiers) {
    // safe integers only: quantities travel as JSON numbers too (app.catalog_tiers_valid agrees)
    if (!Number.isSafeInteger(tier.minQuantity) || tier.minQuantity <= previous) {
      return err(
        CatalogErrors.InvalidPricing({
          reason: 'tiers must have increasing whole quantities',
          minQuantity: tier.minQuantity,
        }),
      );
    }
    if (tier.price.isNegative()) {
      return err(CatalogErrors.InvalidPricing({ reason: 'negative tier price' }));
    }
    if (input.mrp !== null && tier.price.greaterThan(input.mrp)) {
      return err(
        CatalogErrors.SellingAboveMrp({ tier: tier.minQuantity, mrp: input.mrp.toJSON() }),
      );
    }
    previous = tier.minQuantity;
  }
  return ok({
    currency,
    mrp: input.mrp,
    selling: input.selling,
    cost: input.cost,
    wholesaleTiers: input.wholesaleTiers.map((t) => ({ ...t })),
  });
}

export function pricingEquals(a: Pricing, b: Pricing): boolean {
  const same = (x: Money | null, y: Money | null) =>
    x === null || y === null ? x === y : x.equals(y);
  return (
    a.currency === b.currency &&
    same(a.mrp, b.mrp) &&
    a.selling.equals(b.selling) &&
    same(a.cost, b.cost) &&
    a.wholesaleTiers.length === b.wholesaleTiers.length &&
    a.wholesaleTiers.every((t, i) => {
      const other = b.wholesaleTiers[i];
      return other?.minQuantity === t.minQuantity && other.price.equals(t.price);
    })
  );
}

/** The wholesale price for a quantity, or the selling price when no tier applies. */
export function priceForQuantity(pricing: Pricing, quantity: number): Money {
  let best = pricing.selling;
  for (const tier of pricing.wholesaleTiers) {
    if (quantity >= tier.minQuantity) best = tier.price;
  }
  return best;
}

/**
 * Changes a price by a percentage: +10 raises it by a tenth, -5 lowers it by a twentieth. `rupee`
 * rounds the result to the whole major unit (HALF_UP), as Indian shelf prices usually are.
 */
export function applyPercent(
  money: Money,
  percent: number | string,
  rounding: PriceRounding = 'none',
  mode: RoundingMode = 'HALF_UP',
): Result<Money> {
  const parsed = parseDecimal(percent);
  if (parsed === null) return err(CatalogErrors.InvalidPricing({ reason: 'invalid percent' }));
  const scale = 10n ** BigInt(parsed.scale);
  const factor = scale * 100n + parsed.unscaled;
  if (factor < 0n) return err(CatalogErrors.InvalidPricing({ reason: 'percent below -100' }));
  const changed = money.multiplyRational(factor, scale * 100n, mode);
  return ok(rounding === 'rupee' ? changed.roundToMajor(mode) : changed);
}
