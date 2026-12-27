import { Money } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BRANCH,
  GIFT,
  OTHER_BRANCH,
  OTHER_PRODUCT,
  PRODUCT,
  SEGMENT,
  TIERED_RULES,
  context,
  customerFacts,
  facts,
  inr,
  line,
} from '../fixtures';
import { createDefaultRegistries } from './defaults';
import { compareRules, evaluate } from './evaluate';
import { type Facts, type LineFact, type Rule, type RuleSet } from './types';

const rules = (...list: Rule[]): RuleSet => ({ v: 1, rules: list });

describe('evaluate: the SPEC tiered example', () => {
  const tierOf = (rupees: number) => {
    const result = evaluate(TIERED_RULES, facts({ total: inr(rupees), lines: [] }), context());
    return result.rewards.map((g) => `${g.ruleId}:${g.reward.kind}`);
  };

  it('₹500–1,999 earns a Bronze voucher', () => {
    expect(tierOf(500)).toEqual(['bronze:voucher']);
    expect(tierOf(1999.99)).toEqual(['bronze:voucher']);
  });

  it('₹2,000–4,999 earns a Silver voucher and 2 draw entries', () => {
    expect(tierOf(2000)).toEqual(['silver:voucher', 'silver:draw_entries']);
    expect(tierOf(4999)).toEqual(['silver:voucher', 'silver:draw_entries']);
  });

  it('₹5,000 and above earns a Gold voucher with a gift', () => {
    const result = evaluate(TIERED_RULES, facts({ total: inr(5000), lines: [] }), context());
    expect(result.rewards).toEqual([
      {
        ruleId: 'gold',
        actionType: 'issue_voucher',
        reward: { kind: 'voucher', value: inr(500), giftId: GIFT, tierKey: 'gold', validDays: 60, codePrefix: null, codeLength: null },
      },
    ]);
  });

  it('below ₹500 earns nothing, and the trace says why', () => {
    const result = evaluate(TIERED_RULES, facts({ total: inr(499), lines: [] }), context());
    expect(result.rewards).toEqual([]);
    expect(result.trace.matchedRuleIds).toEqual([]);
    expect(result.trace.rules.map((r) => r.ruleId)).toEqual(['gold', 'silver', 'bronze']);
    expect(result.trace.rules[2]?.condition?.children[0]?.reason.text).toBe(
      'Bill total ₹499 is not at least ₹500 and below ₹2,000',
    );
  });
});

describe('evaluate: ordering, stop processing, stages and traces', () => {
  const overlapping = rules(
    {
      id: 'big',
      name: 'Big spender',
      priority: 20,
      when: { all: [{ type: 'invoice_total', gte: '50000' }] },
      then: [{ type: 'grant_points', points: 100 }],
      stopProcessing: true,
    },
    {
      id: 'any',
      name: 'Everyone',
      priority: 10,
      when: { all: [{ type: 'invoice_total', gte: '1' }] },
      then: [{ type: 'grant_points', points: 10 }],
    },
  );

  it('runs rules by priority and honours stopProcessing', () => {
    const result = evaluate(overlapping, facts(), context());
    expect(result.rewards.map((g) => g.ruleId)).toEqual(['big']);
    expect(result.trace.rules[1]).toMatchObject({ ruleId: 'any', evaluated: false, note: { key: 'rule.not_evaluated' } });
    const small = evaluate(overlapping, facts({ total: inr(100), lines: [] }), context());
    expect(small.rewards.map((g) => g.ruleId)).toEqual(['any']);
  });

  it('breaks priority ties on the rule id', () => {
    const a = { id: 'a', name: 'A', priority: 1, when: { type: 'first_purchase' }, then: [] };
    const b = { ...a, id: 'b', name: 'B' };
    expect([b, a].sort(compareRules).map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('skips actions of the other stage and says so', () => {
    const mixed = rules({
      id: 'mixed',
      name: 'Mixed',
      priority: 1,
      when: { all: [{ type: 'invoice_total', gte: '1' }] },
      then: [{ type: 'percentage_discount', basisPoints: 1000 }, { type: 'draw_entries', entries: 1 }],
    });
    const after = evaluate(mixed, facts(), context());
    expect(after.rewards.map((g) => g.reward.kind)).toEqual(['draw_entries']);
    expect(after.trace.rules[0]?.actions[0]).toMatchObject({ applied: false, reason: { key: 'action.stage.checkout' } });
    const atCheckout = evaluate(mixed, facts(), context({ stage: 'checkout' }));
    expect(atCheckout.rewards.map((g) => g.reward.kind)).toEqual(['discount']);
  });

  it('explains any / not groups and unknown types without throwing', () => {
    const grouped = rules({
      id: 'g',
      name: 'Grouped',
      priority: 1,
      when: {
        all: [
          { any: [{ type: 'branch', branchIds: [OTHER_BRANCH] }, { type: 'payment_method', methods: ['upi'] }] },
          { not: { type: 'first_purchase' } },
          { type: 'moon_phase' },
        ],
      },
      then: [{ type: 'teleport' }],
    });
    const result = evaluate(grouped, facts(), context());
    const root = result.trace.rules[0]?.condition;
    expect(root?.passed).toBe(false);
    expect(root?.children.map((c) => [c.node, c.passed])).toEqual([
      ['any', true],
      ['not', true],
      ['leaf', false],
    ]);
    expect(root?.children[2]?.reason.key).toBe('condition.unknown');
  });

  it('stamps the evaluation time and timezone', () => {
    const result = evaluate(overlapping, facts(), context());
    expect(result.trace).toMatchObject({ dslVersion: 1, stage: 'post_purchase', evaluatedAt: '2026-04-01T09:00:00.000Z', timezone: 'Asia/Kolkata' });
  });

  it('honours strategies registered on custom registries', () => {
    const custom = createDefaultRegistries();
    custom.actions.register('bonus_entry', {
      params: {},
      stage: 'post_purchase',
      features: () => ['lucky_draws'],
      apply: () => ({ rewards: [{ kind: 'draw_entries', entries: 1, drawId: null }], reason: { key: 'x', params: {}, text: 'x' } }),
      describe: () => ({ key: 'x', params: {}, text: 'x' }),
    });
    const set = rules({ id: 'c', name: 'C', priority: 1, when: { type: 'first_purchase', value: false }, then: [{ type: 'bonus_entry' }] });
    expect(evaluate(set, facts(), context(), custom).rewards).toHaveLength(1);
    expect(evaluate(set, facts(), context()).rewards).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Determinism properties
// ---------------------------------------------------------------------------------------------

const PRODUCTS = [PRODUCT, OTHER_PRODUCT];

const lineArb: fc.Arbitrary<LineFact> = fc
  .record({
    product: fc.constantFrom(...PRODUCTS),
    qty: fc.integer({ min: 1, max: 9000 }),
    total: fc.integer({ min: 0, max: 5_000_000 }),
  })
  .map(({ product, qty, total }) => line({ productId: product, quantityScaled: BigInt(qty), total: Money.of(total, 'INR') }));

const factsArb: fc.Arbitrary<Facts> = fc
  .record({
    lines: fc.array(lineArb, { maxLength: 4 }),
    methods: fc.subarray(['upi', 'cash', 'card']),
    branch: fc.constantFrom(BRANCH, OTHER_BRANCH, null),
    at: fc.integer({ min: Date.UTC(2026, 0, 1), max: Date.UTC(2026, 11, 31) }),
    visits: fc.integer({ min: 0, max: 30 }),
    inSegment: fc.boolean(),
    known: fc.boolean(),
  })
  .map((r) =>
    facts({
      lines: r.lines,
      paymentMethods: r.methods,
      branchId: r.branch,
      occurredAt: new Date(r.at),
      customer: r.known
        ? customerFacts({ priorVisitCount: r.visits, segmentIds: r.inSegment ? [SEGMENT] : [], lastPurchaseAt: r.visits ? new Date(r.at - 86_400_000 * 40) : null })
        : null,
    }),
  );

/** A pool of rules with distinct ids and overlapping conditions, some with stopProcessing. */
const RULE_POOL: readonly Rule[] = [
  ...TIERED_RULES.rules,
  { id: 'upi', name: 'UPI bonus', priority: 15, when: { type: 'payment_method', methods: ['upi'] }, then: [{ type: 'grant_points', perAmount: '10000' }] },
  { id: 'fifth', name: 'Fifth visit', priority: 15, when: { type: 'visit_count', every: 5 }, then: [{ type: 'draw_entries', entries: 1 }], stopProcessing: true },
  { id: 'seg', name: 'VIP', priority: 40, when: { all: [{ type: 'customer_segment', segmentIds: [SEGMENT] }, { not: { type: 'branch', branchIds: [OTHER_BRANCH] } }] }, then: [{ type: 'tier_upgrade', tierKey: 'vip' }] },
  { id: 'weekend', name: 'Weekend', priority: 5, when: { type: 'day_of_week', days: [6, 7] }, then: [{ type: 'instant_win_play', game: 'spin_wheel' }] },
  { id: 'winback', name: 'Win back', priority: 25, when: { type: 'days_since_last_purchase', gte: 30 }, then: [{ type: 'issue_voucher', value: '5000' }], stopProcessing: true },
];

describe('evaluate: determinism (fast-check)', () => {
  it('gives the same output for the same facts and context', () => {
    fc.assert(
      fc.property(factsArb, (f) => {
        const ruleSet: RuleSet = { v: 1, rules: RULE_POOL };
        expect(evaluate(ruleSet, f, context())).toEqual(evaluate(ruleSet, f, context()));
      }),
      { numRuns: 200 },
    );
  });

  it('is independent of the order rules are stored in', () => {
    fc.assert(
      fc.property(factsArb, fc.shuffledSubarray([...RULE_POOL], { minLength: RULE_POOL.length }), (f, shuffled) => {
        const a = evaluate({ v: 1, rules: RULE_POOL }, f, context());
        const b = evaluate({ v: 1, rules: shuffled }, f, context());
        expect(b).toEqual(a);
      }),
      { numRuns: 200 },
    );
  });

  it('never grants more rewards than the matched rules define', () => {
    fc.assert(
      fc.property(factsArb, (f) => {
        const result = evaluate({ v: 1, rules: RULE_POOL }, f, context());
        const matched = new Set(result.trace.matchedRuleIds);
        for (const grant of result.rewards) expect(matched.has(grant.ruleId)).toBe(true);
        const maxPerRule = new Map(RULE_POOL.map((r) => [r.id, r.then.length]));
        for (const id of matched) {
          expect(result.rewards.filter((g) => g.ruleId === id).length).toBeLessThanOrEqual(maxPerRule.get(id) ?? 0);
        }
      }),
      { numRuns: 200 },
    );
  });
});
