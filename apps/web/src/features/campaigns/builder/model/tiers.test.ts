import { describe, expect, it } from 'vitest';
import { fromRuleSet, toRuleSet } from './dsl';
import { TEMPLATE_RULES, TEST_CATALOG } from './test-fixtures';
import { rulesToTiers, starterTiers, tiersToRules, validateTiers, type SpendTier } from './tiers';
import { createIdFactory } from './tree';
import { validateModel } from './validate';

const NAMES = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold' };

function tier(overrides: Partial<SpendTier>): SpendTier {
  return {
    key: 't',
    name: 'Tier',
    minAmount: '50000',
    voucherValue: '10000',
    giftId: null,
    drawEntries: null,
    validDays: 30,
    ...overrides,
  };
}

describe('tiered spend helper', () => {
  it('writes the SPEC tiered example as highest-first rules with ranges and stops', () => {
    const rules = tiersToRules(starterTiers(NAMES), createIdFactory());
    const written = toRuleSet({ rules: [...rules] });
    expect(written.rules.map((rule) => [rule.id, rule.priority, rule.stopProcessing ?? false])).toEqual([
      ['gold', 30, true],
      ['silver', 20, true],
      ['bronze', 10, false],
    ]);
    expect(written.rules.map((rule) => rule.when)).toEqual([
      { all: [{ type: 'invoice_total', gte: '500000' }] },
      { all: [{ type: 'invoice_total', gte: '200000', lt: '500000' }] },
      { all: [{ type: 'invoice_total', gte: '50000', lt: '200000' }] },
    ]);
    expect(written.rules[1]?.then).toEqual([
      { type: 'issue_voucher', value: '20000', validDays: 30, tierKey: 'silver' },
      { type: 'draw_entries', entries: 2 },
    ]);
    expect(validateModel({ rules: [...rules] }, TEST_CATALOG)).toEqual([]);
  });

  it('reads the tiered template back into tiers and regenerates the same rules', () => {
    const { model } = fromRuleSet(TEMPLATE_RULES.tiered_spend, createIdFactory());
    const tiers = rulesToTiers(model);
    expect(tiers?.map((t) => [t.key, t.minAmount, t.voucherValue, t.drawEntries])).toEqual([
      ['bronze', '50000', '10000', null],
      ['silver', '200000', '20000', 2],
      ['gold', '500000', '50000', null],
    ]);
    const regenerated = tiersToRules(tiers ?? [], createIdFactory('x'));
    const expected = (TEMPLATE_RULES.tiered_spend as { rules: unknown[] }).rules;
    expect(toRuleSet({ rules: [...regenerated] }).rules).toEqual(
      expected.map((rule) => ({ ...(rule as object), name: expect.any(String) })),
    );
  });

  it('attaches a gift to the top tier', () => {
    const tiers = starterTiers(NAMES).map((t) =>
      t.key === 'gold' ? { ...t, giftId: '0b6f9c55-6c1f-4b5c-9a4b-1f2f0a9c1d10' } : t,
    );
    const [gold] = tiersToRules(tiers, createIdFactory());
    expect(gold?.then[0]?.params).toMatchObject({ value: '50000', giftId: '0b6f9c55-6c1f-4b5c-9a4b-1f2f0a9c1d10' });
  });

  it('does not treat other rule sets as tiers', () => {
    for (const key of ['spend_get', 'festival', 'refer_a_friend', 'buy_x_get_y']) {
      expect(rulesToTiers(fromRuleSet(TEMPLATE_RULES[key], createIdFactory()).model), key).toBeNull();
    }
  });

  it('refuses gaps between tiers', () => {
    const { model } = fromRuleSet(
      {
        v: 1,
        rules: [
          { id: 'hi', name: 'Hi', priority: 20, when: { all: [{ type: 'invoice_total', gte: '300000' }] }, then: [] },
          {
            id: 'lo',
            name: 'Lo',
            priority: 10,
            when: { all: [{ type: 'invoice_total', gte: '100000', lt: '200000' }] },
            then: [],
          },
        ],
      },
      createIdFactory(),
    );
    expect(rulesToTiers(model)).toBeNull();
  });

  it('validates the entered tiers', () => {
    expect(validateTiers(starterTiers(NAMES))).toEqual([]);
    expect(validateTiers([tier({ key: 'only' })])).toEqual([{ index: null, code: 'too_few' }]);
    expect(
      validateTiers([
        tier({ key: 'a', minAmount: '200000' }),
        tier({ key: 'a', minAmount: '100000', name: ' ' }),
        tier({ key: 'Bad Key', minAmount: '', voucherValue: '0', validDays: 0 }),
        tier({ key: 'd', minAmount: '900000', voucherValue: null, drawEntries: null }),
        tier({ key: 'e', minAmount: '990000', voucherValue: null, drawEntries: 1001 }),
      ]),
    ).toEqual([
      { index: 1, code: 'name_required' },
      { index: 1, code: 'key_duplicate' },
      { index: 1, code: 'amount_order' },
      { index: 2, code: 'key_invalid' },
      { index: 2, code: 'amount_required' },
      { index: 2, code: 'value_invalid' },
      { index: 2, code: 'days_invalid' },
      { index: 3, code: 'reward_missing' },
      { index: 4, code: 'entries_invalid' },
    ]);
  });
});
