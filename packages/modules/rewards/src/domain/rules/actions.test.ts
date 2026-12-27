import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { CATEGORY, GIFT, OTHER_PRODUCT, PRODUCT, context, facts, inr, line, type FactsOverrides } from '../fixtures';
import { defaultRegistries } from './defaults';
import { Params } from './params';
import { type EvaluationContext, type RewardItem } from './types';

function apply(node: Record<string, unknown>, overrides: FactsOverrides = {}, ctx: Partial<EvaluationContext> = {}) {
  const type = typeof node.type === 'string' ? node.type : '';
  const strategy = defaultRegistries().actions.get(type);
  if (!strategy) throw new Error(`no strategy ${type}`);
  return strategy.apply(new Params(node), facts(overrides), context(ctx));
}

function discountOf(items: readonly RewardItem[]): bigint | null {
  const first = items[0];
  return first?.kind === 'discount' ? first.amount.amount : null;
}

const checkout = { stage: 'checkout' as const };

describe('checkout actions', () => {
  it('percentage_discount takes a share of the eligible items, capped', () => {
    expect(discountOf(apply({ type: 'percentage_discount', basisPoints: 1000 }, {}, checkout).rewards)).toBe(10_000n);
    expect(discountOf(apply({ type: 'percentage_discount', basisPoints: 1000, maxDiscount: '5000' }, {}, checkout).rewards)).toBe(5000n);
    const lines = [line({ total: inr(400) }), line({ productId: OTHER_PRODUCT, categoryId: null, total: inr(600) })];
    expect(
      discountOf(apply({ type: 'percentage_discount', basisPoints: 5000, productIds: [OTHER_PRODUCT] }, { lines }, checkout).rewards),
    ).toBe(30_000n);
    const none = apply({ type: 'percentage_discount', basisPoints: 5000, productIds: ['12345678-1234-4234-8234-123456789012'] }, { lines });
    expect(none.rewards).toEqual([]);
    expect(none.reason.key).toBe('action.percentage_discount.none');
  });

  it('percentage_discount uses the bill total when a purchase has no lines (external claim)', () => {
    expect(discountOf(apply({ type: 'percentage_discount', basisPoints: 1000 }, { lines: [], total: inr(250) }).rewards)).toBe(2500n);
  });

  it('flat_discount never exceeds the eligible amount', () => {
    expect(discountOf(apply({ type: 'flat_discount', amount: '20000' }).rewards)).toBe(20_000n);
    expect(discountOf(apply({ type: 'flat_discount', amount: '500000' }).rewards)).toBe(100_000n);
  });

  it('free_item discounts the item when it is on the bill', () => {
    const lines = [line({ quantityScaled: 3000n, total: inr(300) })];
    expect(discountOf(apply({ type: 'free_item', productId: PRODUCT }, { lines }).rewards)).toBe(10_000n);
    expect(discountOf(apply({ type: 'free_item', productId: PRODUCT, quantity: '2' }, { lines }).rewards)).toBe(20_000n);
    expect(discountOf(apply({ type: 'free_item', productId: PRODUCT, quantity: '5' }, { lines }).rewards)).toBe(30_000n);
    const absent = apply({ type: 'free_item', productId: OTHER_PRODUCT }, { lines });
    expect(absent.rewards).toEqual([]);
    expect(apply({ type: 'free_item', productId: PRODUCT }, { lines }).rewards[0]).toMatchObject({ rewardType: 'free_item' });
  });

  it('buy_x_get_y discounts the cheapest units per group', () => {
    const lines = [
      line({ quantityScaled: 2000n, total: inr(200) }),
      line({ productId: OTHER_PRODUCT, categoryId: CATEGORY, quantityScaled: 1000n, total: inr(50) }),
    ];
    // 3 units (100, 100, 50): one group of 2+1, the ₹50 unit is free
    expect(discountOf(apply({ type: 'buy_x_get_y', buyQuantity: 2, getQuantity: 1 }, { lines }).rewards)).toBe(5000n);
    expect(
      discountOf(apply({ type: 'buy_x_get_y', buyQuantity: 2, getQuantity: 1, discountBasisPoints: 5000 }, { lines }).rewards),
    ).toBe(2500n);
    expect(apply({ type: 'buy_x_get_y', buyQuantity: 3, getQuantity: 1 }, { lines }).rewards).toEqual([]);
    const many = [line({ quantityScaled: 9000n, total: inr(900) })];
    expect(discountOf(apply({ type: 'buy_x_get_y', buyQuantity: 2, getQuantity: 1 }, { lines: many }).rewards)).toBe(30_000n);
    expect(
      discountOf(apply({ type: 'buy_x_get_y', buyQuantity: 2, getQuantity: 1, maxApplications: 1 }, { lines: many }).rewards),
    ).toBe(10_000n);
  });

  it('free_delivery grants the flag', () => {
    expect(apply({ type: 'free_delivery' }).rewards).toEqual([{ kind: 'free_delivery' }]);
  });
});

describe('post-purchase actions', () => {
  it('issue_voucher carries value, gift, tier, validity and code spec', () => {
    const out = apply({ type: 'issue_voucher', value: '10000', giftId: GIFT, tierKey: 'gold', codePrefix: 'GOLD', codeLength: 10 });
    expect(out.rewards).toEqual([
      { kind: 'voucher', value: inr(100), giftId: GIFT, tierKey: 'gold', validDays: 30, codePrefix: 'GOLD', codeLength: 10 },
    ]);
    expect(apply({ type: 'issue_voucher', giftId: GIFT, validDays: 7 }).rewards[0]).toMatchObject({ value: null, validDays: 7 });
  });

  it('draw_entries: fixed or one per amount, capped', () => {
    expect(apply({ type: 'draw_entries', entries: 3 }).rewards).toEqual([{ kind: 'draw_entries', entries: 3, drawId: null }]);
    expect(apply({ type: 'draw_entries', perAmount: '50000' }, { total: inr(1999) }).rewards).toEqual([
      { kind: 'draw_entries', entries: 3, drawId: null },
    ]);
    expect(apply({ type: 'draw_entries', perAmount: '50000', maxEntries: 2 }, { total: inr(1999) }).rewards[0]).toMatchObject({ entries: 2 });
    const below = apply({ type: 'draw_entries', perAmount: '50000' }, { total: inr(499) });
    expect(below.rewards).toEqual([]);
    expect(below.reason.key).toBe('action.draw_entries.none');
  });

  it('grant_points: fixed or per amount with a step, capped', () => {
    expect(apply({ type: 'grant_points', points: 50 }).rewards).toEqual([{ kind: 'points', points: 50 }]);
    expect(apply({ type: 'grant_points', perAmount: '10000', pointsPerStep: 5 }).rewards).toEqual([{ kind: 'points', points: 50 }]);
    expect(apply({ type: 'grant_points', perAmount: '10000', maxPoints: 4 }).rewards).toEqual([{ kind: 'points', points: 4 }]);
    expect(apply({ type: 'grant_points', perAmount: '10000' }, { total: Money.zero('INR') }).rewards).toEqual([]);
  });

  it('points_multiplier, instant_win_play and tier_upgrade', () => {
    expect(apply({ type: 'points_multiplier', basisPoints: 20000 }).rewards).toEqual([{ kind: 'points_multiplier', basisPoints: 20000 }]);
    expect(apply({ type: 'instant_win_play', game: 'spin_wheel', plays: 2 }).rewards).toEqual([
      { kind: 'instant_win_play', game: 'spin_wheel', plays: 2 },
    ]);
    expect(apply({ type: 'instant_win_play', game: 'scratch_card' }).rewards).toEqual([
      { kind: 'instant_win_play', game: 'scratch_card', plays: 1 },
    ]);
    expect(apply({ type: 'tier_upgrade', tierKey: 'gold' }).rewards).toEqual([{ kind: 'tier_upgrade', tierKey: 'gold' }]);
  });

  it('declares plan features per action', () => {
    const features = (node: Record<string, unknown>) =>
      defaultRegistries()
        .actions.get(typeof node.type === 'string' ? node.type : '')
        ?.features(new Params(node));
    expect(features({ type: 'issue_voucher', value: '100' })).toEqual(['vouchers']);
    expect(features({ type: 'issue_voucher', giftId: GIFT })).toEqual(['vouchers', 'gifts']);
    expect(features({ type: 'instant_win_play', game: 'scratch_card' })).toEqual(['instant_win']);
    expect(features({ type: 'draw_entries', entries: 1 })).toEqual(['lucky_draws']);
    expect(features({ type: 'grant_points', points: 1 })).toEqual(['loyalty']);
    expect(features({ type: 'flat_discount', amount: '100' })).toEqual(['coupons']);
  });

  it('every built-in action describes itself', () => {
    const registries = defaultRegistries();
    const examples: Record<string, Record<string, unknown>> = {
      percentage_discount: { basisPoints: 1000, maxDiscount: '20000' },
      flat_discount: { amount: '10000' },
      free_item: { productId: PRODUCT },
      buy_x_get_y: { buyQuantity: 2, getQuantity: 1 },
      free_delivery: {},
      issue_voucher: { value: '10000', validDays: 30 },
      draw_entries: { perAmount: '50000' },
      grant_points: { points: 10 },
      points_multiplier: { basisPoints: 20000 },
      instant_win_play: { game: 'spin_wheel' },
      tier_upgrade: { tierKey: 'gold' },
    };
    for (const type of registries.actions.types()) {
      const node = examples[type];
      expect(node, type).toBeDefined();
      expect(registries.actions.get(type)?.describe(new Params({ type, ...node })).text.length, type).toBeGreaterThan(3);
    }
    expect(registries.actions.get('percentage_discount')?.describe(new Params(examples.percentage_discount ?? {})).text).toBe(
      '10% off (up to ₹200)',
    );
    expect(registries.actions.get('draw_entries')?.describe(new Params({ perAmount: '50000' })).text).toBe(
      'One draw entry for every ₹500 spent',
    );
  });
});
