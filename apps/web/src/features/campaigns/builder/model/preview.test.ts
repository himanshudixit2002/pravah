import { describe, expect, it } from 'vitest';
import { fromRuleSet } from './dsl';
import { previewAction, previewRules, voucherTierOf } from './preview';
import { TEMPLATE_RULES } from './test-fixtures';
import { createIdFactory } from './tree';

describe('live preview', () => {
  it('shows the tiered template as a voucher per tier, with entries on silver', () => {
    const { model } = fromRuleSet(TEMPLATE_RULES.tiered_spend, createIdFactory());
    const preview = previewRules(model, 'INR');
    expect(preview.map((rule) => rule.rewards.map((reward) => reward.kind))).toEqual([
      ['voucher'],
      ['voucher', 'draw_entries'],
      ['voucher'],
    ]);
    expect(preview[0]?.rewards[0]).toEqual({
      kind: 'voucher',
      value: { amount: '50000', currency: 'INR' },
      withGift: false,
      tierKey: 'gold',
      validDays: 30,
      codePrefix: null,
    });
    expect(preview[0]?.stopProcessing).toBe(true);
    expect(preview[2]?.when).toEqual({
      kind: 'group',
      combinator: 'all',
      items: [{ kind: 'leaf', type: 'invoice_total', params: { gte: '50000', lt: '200000' } }],
    });
  });

  it('describes checkout discounts and post-purchase rewards', () => {
    const action = (type: string, params: Record<string, unknown>) =>
      previewAction({ id: 'a', type, params }, 'INR');
    expect(action('percentage_discount', { basisPoints: 1000, maxDiscount: '20000', categoryIds: ['c'] })).toEqual({
      kind: 'percent_off',
      basisPoints: 1000,
      cap: { amount: '20000', currency: 'INR' },
      scoped: true,
    });
    expect(action('buy_x_get_y', { buyQuantity: 2, getQuantity: 1 })).toEqual({
      kind: 'buy_x_get_y',
      buy: 2,
      get: 1,
      discountBasisPoints: 10_000,
    });
    expect(action('draw_entries', { perAmount: '50000', maxEntries: 20 })).toEqual({
      kind: 'draw_entries',
      entries: null,
      perAmount: { amount: '50000', currency: 'INR' },
      maxEntries: 20,
    });
    expect(action('grant_points', { points: 50 })).toMatchObject({ kind: 'points', points: 50, pointsPerStep: 1 });
    expect(action('instant_win_play', { game: 'spin_wheel' })).toEqual({
      kind: 'instant_win',
      game: 'spin_wheel',
      plays: 1,
    });
    expect(action('issue_voucher', { giftId: 'g' })).toMatchObject({ kind: 'voucher', value: null, withGift: true });
    expect(action('flat_discount', { amount: 'oops' })).toEqual({ kind: 'flat_off', amount: null, scoped: false });
    expect(action('teleport', {})).toEqual({ kind: 'custom', type: 'teleport' });
  });

  it('summarises "not" and empty rules', () => {
    const { model } = fromRuleSet(
      {
        v: 1,
        rules: [{ id: 'r', name: 'R', priority: 1, when: { not: { type: 'first_purchase' } }, then: [] }],
      },
      createIdFactory(),
    );
    expect(previewRules(model, 'INR')[0]).toMatchObject({
      when: { kind: 'not', item: { kind: 'leaf', type: 'first_purchase' } },
      rewards: [],
    });
  });

  it('styles voucher cards by tier key', () => {
    expect(voucherTierOf('bronze')).toBe('bronze');
    expect(voucherTierOf('silver')).toBe('silver');
    expect(voucherTierOf('welcome')).toBe('gold');
    expect(voucherTierOf(null)).toBe('gold');
  });
});
