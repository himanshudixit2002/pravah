import { Money, Percentage } from '@pravah/kernel';
import { p, type Params } from '../params';
import { type ActionOutcome, type ActionStrategy } from '../registry';
import {
  ITEM_FILTER,
  formatMinor,
  formatQuantity,
  matchingLines,
  sumLines,
  unitValueMinor,
} from '../support';
import { describe, type Facts } from '../types';

/** Bound on the units buy-x-get-y expands, so a pathological cart cannot blow up evaluation. */
export const MAX_BXGY_UNITS = 10_000;

function hasItemFilter(params: Params): boolean {
  return params.texts('productIds').length + params.texts('categoryIds').length > 0;
}

/** The amount a discount applies to: matching lines, or the whole bill when no filter and no lines. */
function discountBase(params: Params, facts: Facts, currency: string): Money {
  const lines = facts.purchase.lines;
  if (lines.length === 0) return hasItemFilter(params) ? Money.zero(currency) : facts.purchase.total;
  return sumLines(matchingLines(lines, params), currency);
}

function nothing(type: string, text: string): ActionOutcome {
  return { rewards: [], reason: describe(`action.${type}.none`, text) };
}

function discountOutcome(
  type: string,
  amount: Money,
  rewardType: 'discount' | 'free_item',
): ActionOutcome {
  return {
    rewards: [{ kind: 'discount', amount, rewardType }],
    reason: describe(`action.${type}.applied`, `Discount of ${amount.format({ trimZeroFraction: true })}`, {
      amount: amount.amount.toString(),
    }),
  };
}

/** Percentage off the eligible items, optionally capped. */
export const percentageDiscountAction: ActionStrategy = {
  params: { basisPoints: p.int(1, 10_000), maxDiscount: p.money(true), ...ITEM_FILTER },
  stage: 'checkout',
  features: () => ['coupons'],
  apply(params, facts, context) {
    const base = discountBase(params, facts, context.currency);
    if (!base.isPositive()) return nothing('percentage_discount', 'No eligible items on the bill');
    let amount = base.percentage(Percentage.fromBasisPoints(params.int('basisPoints') ?? 0));
    const cap = params.money('maxDiscount', context.currency);
    if (cap !== null && amount.greaterThan(cap)) amount = cap;
    if (amount.greaterThan(base)) amount = base;
    return amount.isPositive()
      ? discountOutcome('percentage_discount', amount, 'discount')
      : nothing('percentage_discount', 'The discount rounds to zero');
  },
  describe(params) {
    const pct = Percentage.fromBasisPoints(params.int('basisPoints') ?? 0).toString();
    const cap = params.money('maxDiscount', 'INR');
    return describe(
      'action.percentage_discount',
      `${pct} off${cap ? ` (up to ${cap.format({ trimZeroFraction: true })})` : ''}`,
      { basisPoints: params.int('basisPoints'), maxDiscount: cap?.amount.toString() ?? null },
    );
  },
};

/** A flat amount off, never more than the eligible items cost. */
export const flatDiscountAction: ActionStrategy = {
  params: { amount: p.money(), ...ITEM_FILTER },
  stage: 'checkout',
  features: () => ['coupons'],
  refine: (params) => ((params.money('amount', 'INR')?.isPositive() ?? false) ? [] : ['amount must be positive']),
  apply(params, facts, context) {
    const base = discountBase(params, facts, context.currency);
    if (!base.isPositive()) return nothing('flat_discount', 'No eligible items on the bill');
    const amount = Money.min(params.money('amount', context.currency) ?? Money.zero(context.currency), base);
    return discountOutcome('flat_discount', amount, 'discount');
  },
  describe: (params) =>
    describe(
      'action.flat_discount',
      `${formatMinor(params.money('amount', 'INR')?.amount ?? 0n, 'INR')} off`,
      { amount: params.money('amount', 'INR')?.amount.toString() ?? null },
    ),
};

/** A product free when it is on the bill (up to `quantity`). */
export const freeItemAction: ActionStrategy = {
  params: { productId: p.uuid(), quantity: p.quantity(true) },
  stage: 'checkout',
  features: () => ['coupons'],
  apply(params, facts, context) {
    const productId = params.text('productId');
    let remaining = params.quantity('quantity') ?? 1000n;
    let value = 0n;
    for (const line of facts.purchase.lines.filter((l) => l.productId === productId)) {
      if (remaining <= 0n) break;
      const take = line.quantityScaled < remaining ? line.quantityScaled : remaining;
      value += (unitValueMinor(line) * take * 2n + 1000n) / 2000n;
      remaining -= take;
    }
    if (value <= 0n) return nothing('free_item', 'Add the free item to the bill to get it');
    return discountOutcome('free_item', Money.of(value, context.currency), 'free_item');
  },
  describe: (params) =>
    describe('action.free_item', `${formatQuantity(params.quantity('quantity') ?? 1000n)} free item`, {
      productId: params.text('productId'),
      quantity: formatQuantity(params.quantity('quantity') ?? 1000n),
    }),
};

/**
 * Buy X get Y: for every `buyQuantity + getQuantity` eligible units, the cheapest `getQuantity` units are
 * discounted by `discountBasisPoints` (default 100%: free). Whole units only.
 */
export const buyXGetYAction: ActionStrategy = {
  params: {
    buyQuantity: p.int(1, 100),
    getQuantity: p.int(1, 100),
    discountBasisPoints: p.int(1, 10_000, true),
    maxApplications: p.int(1, 1000, true),
    ...ITEM_FILTER,
  },
  stage: 'checkout',
  features: () => ['coupons'],
  apply(params, facts, context) {
    const units: bigint[] = [];
    for (const line of matchingLines(facts.purchase.lines, params)) {
      const whole = Number(line.quantityScaled / 1000n);
      const value = unitValueMinor(line);
      for (let i = 0; i < whole && units.length < MAX_BXGY_UNITS; i += 1) units.push(value);
    }
    const buy = params.int('buyQuantity') ?? 1;
    const get = params.int('getQuantity') ?? 1;
    let applications = Math.floor(units.length / (buy + get));
    const max = params.int('maxApplications');
    if (max !== null) applications = Math.min(applications, max);
    if (applications === 0) {
      return nothing('buy_x_get_y', `Buy ${buy + get} eligible items to get ${get} free`);
    }
    const free = units.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).slice(0, applications * get);
    const freeValue = Money.of(
      free.reduce((acc, v) => acc + v, 0n),
      context.currency,
    );
    const amount = freeValue.percentage(
      Percentage.fromBasisPoints(params.int('discountBasisPoints') ?? 10_000),
    );
    return amount.isPositive()
      ? discountOutcome('buy_x_get_y', amount, 'discount')
      : nothing('buy_x_get_y', 'The free items cost nothing');
  },
  describe: (params) =>
    describe(
      'action.buy_x_get_y',
      `Buy ${params.int('buyQuantity') ?? 1} get ${params.int('getQuantity') ?? 1}${
        (params.int('discountBasisPoints') ?? 10_000) === 10_000
          ? ' free'
          : ` at ${Percentage.fromBasisPoints(params.int('discountBasisPoints') ?? 0).toString()} off`
      }`,
      {
        buyQuantity: params.int('buyQuantity'),
        getQuantity: params.int('getQuantity'),
        discountBasisPoints: params.int('discountBasisPoints') ?? 10_000,
      },
    ),
};

/** Free delivery on the order (orders and storefront checkout apply it). */
export const freeDeliveryAction: ActionStrategy = {
  params: {},
  stage: 'checkout',
  features: () => ['coupons'],
  apply: () => ({
    rewards: [{ kind: 'free_delivery' }],
    reason: describe('action.free_delivery.applied', 'Free delivery'),
  }),
  describe: () => describe('action.free_delivery', 'Free delivery'),
};
