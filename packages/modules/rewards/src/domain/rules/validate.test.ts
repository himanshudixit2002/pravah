import { describe, expect, it } from 'vitest';
import { SIMPLE_RULES, TIERED_RULES } from '../fixtures';
import { campaignTemplates } from '../campaign/templates';
import { createDefaultRegistries, defaultRegistries } from './defaults';
import { p } from './params';
import { type ConditionStrategy } from './registry';
import { describe as describeText } from './types';
import { RULE_LIMITS, checkRuleSet, requiredFeatures, stagesOf, validateRuleSet } from './validate';

const registries = defaultRegistries();

function issuesOf(input: unknown): readonly { path: string; message: string }[] {
  return checkRuleSet(input, registries).issues;
}

function rule(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'r1',
    name: 'Rule',
    priority: 1,
    when: { type: 'first_purchase' },
    then: [{ type: 'grant_points', points: 10 }],
    ...overrides,
  };
}

describe('validateRuleSet', () => {
  it('accepts the built-in fixtures and every template', () => {
    expect(validateRuleSet(SIMPLE_RULES, registries).ok).toBe(true);
    expect(validateRuleSet(TIERED_RULES, registries).ok).toBe(true);
    for (const template of campaignTemplates) {
      expect(checkRuleSet(template.rules, registries).issues, template.key).toEqual([]);
    }
  });

  it('accepts an empty draft and nested all / any / not groups', () => {
    expect(validateRuleSet({ v: 1, rules: [] }, registries).ok).toBe(true);
    const nested = rule({
      when: {
        all: [
          { any: [{ type: 'payment_method', methods: ['upi'] }, { type: 'branch', branchIds: ['55555555-5555-4555-8555-555555555555'] }] },
          { not: { type: 'first_purchase' } },
        ],
      },
    });
    expect(issuesOf({ v: 1, rules: [nested] })).toEqual([]);
  });

  it('rejects a wrong version, unknown fields and non-objects with paths', () => {
    expect(issuesOf(null)).toEqual([{ path: '', message: 'must be an object { v: 1, rules: [...] }' }]);
    expect(issuesOf({ v: 2, rules: [] }).map((i) => i.path)).toEqual(['v']);
    expect(issuesOf({ v: 1, rules: [], extra: true }).map((i) => i.path)).toEqual(['extra']);
    expect(issuesOf({ v: 1, rules: 'x' }).map((i) => i.path)).toEqual(['rules']);
    const result = validateRuleSet({ v: 2, rules: [] }, registries);
    expect(!result.ok && result.error.code).toBe('RULES_INVALID');
  });

  it('rejects bad rule ids, duplicate ids, names, priorities and unknown rule fields', () => {
    const issues = issuesOf({
      v: 1,
      rules: [
        rule({ id: 'Bad Id' }),
        rule({ id: 'dup' }),
        rule({ id: 'dup', name: '', priority: 5000, colour: 'red', stopProcessing: 'yes' }),
      ],
    });
    expect(issues.map((i) => i.path)).toEqual([
      'rules[0].id',
      'rules[2].colour',
      'rules[2].id',
      'rules[2].name',
      'rules[2].priority',
      'rules[2].stopProcessing',
    ]);
    expect(issues.find((i) => i.path === 'rules[2].id')?.message).toBe('duplicate rule id dup');
  });

  it('rejects unknown types, bad params, missing params and extra params', () => {
    const issues = issuesOf({
      v: 1,
      rules: [
        rule({ when: { type: 'moon_phase' } }),
        rule({ id: 'r2', when: { type: 'invoice_total', gte: '12.50' } }),
        rule({ id: 'r3', when: { type: 'branch' } }),
        rule({ id: 'r4', when: { type: 'first_purchase', colour: 'red' } }),
        rule({ id: 'r5', then: [{ type: 'teleport' }] }),
      ],
    });
    expect(issues).toEqual([
      { path: 'rules[0].when.type', message: 'unknown condition type moon_phase' },
      { path: 'rules[1].when.gte', message: 'must be minor units as a non-negative integer string' },
      { path: 'rules[2].when.branchIds', message: 'is required' },
      { path: 'rules[3].when.colour', message: 'is not a parameter' },
      { path: 'rules[4].then[0].type', message: 'unknown action type teleport' },
    ]);
  });

  it('runs strategy refinements: empty ranges, missing bounds, exclusive params', () => {
    const issues = issuesOf({
      v: 1,
      rules: [
        rule({ when: { type: 'invoice_total' } }),
        rule({ id: 'r2', when: { type: 'invoice_total', gte: '500', lt: '500' } }),
        rule({ id: 'r3', then: [{ type: 'draw_entries', entries: 2, perAmount: '50000' }] }),
        rule({ id: 'r4', then: [{ type: 'issue_voucher', validDays: 10 }] }),
        rule({ id: 'r5', when: { type: 'time_of_day', from: '10:00', to: '10:00' } }),
      ],
    });
    expect(issues.map((i) => `${i.path}: ${i.message}`)).toEqual([
      'rules[0].when: needs at least one of gte, gt, lte, lt',
      'rules[1].when: the range is empty: the lower bound must be below the upper bound',
      'rules[2].then[0]: set exactly one of entries or perAmount',
      'rules[3].then[0]: set a value, a giftId or both',
      'rules[4].when: from and to must differ',
    ]);
  });

  it('enforces the size limits', () => {
    const tooMany = Array.from({ length: RULE_LIMITS.maxRules + 1 }, (_, i) => rule({ id: `r${i}` }));
    expect(issuesOf({ v: 1, rules: tooMany }).map((i) => i.path)).toEqual(['rules']);
    let deep: Record<string, unknown> = { type: 'first_purchase' };
    for (let i = 0; i < RULE_LIMITS.maxDepth; i += 1) deep = { not: deep };
    expect(issuesOf({ v: 1, rules: [rule({ when: deep })] })[0]?.message).toContain('nests deeper');
    expect(issuesOf({ v: 1, rules: [rule({ when: { all: [] } })] })[0]?.path).toBe('rules[0].when.all');
    expect(issuesOf({ v: 1, rules: [rule({ then: [] })] })[0]?.path).toBe('rules[0].then');
    expect(issuesOf({ v: 1, rules: [rule({ when: { all: [{ type: 'first_purchase' }], any: [] } })] })[0]?.message).toBe(
      'a group has exactly one of all, any or not',
    );
  });

  it('returns a typed copy of the rule set', () => {
    const result = validateRuleSet(TIERED_RULES, registries);
    expect(result.ok && result.value).toEqual(TIERED_RULES);
  });
});

describe('rule set metadata', () => {
  it('collects plan features and stages from the actions', () => {
    expect(requiredFeatures(TIERED_RULES, registries)).toEqual(['gifts', 'lucky_draws', 'vouchers']);
    expect(stagesOf(TIERED_RULES, registries)).toEqual(['post_purchase']);
    const coupon = {
      v: 1 as const,
      rules: [
        {
          id: 'ten-off',
          name: '10% off',
          priority: 1,
          when: { all: [{ type: 'invoice_total', gte: '50000' }] },
          then: [{ type: 'percentage_discount', basisPoints: 1000 }],
        },
      ],
    };
    expect(requiredFeatures(coupon, registries)).toEqual(['coupons']);
    expect(stagesOf(coupon, registries)).toEqual(['checkout']);
  });
});

describe('registries (open/closed)', () => {
  it('accepts a newly registered condition without touching existing code', () => {
    const custom = createDefaultRegistries();
    const weatherIsSunny: ConditionStrategy = {
      params: { city: p.text('^[A-Za-z ]+$', 1, 40) },
      evaluate: () => ({ passed: true, reason: describeText('condition.sunny', 'Sunny') }),
      describe: () => describeText('condition.sunny', 'When it is sunny'),
    };
    custom.conditions.register('sunny', weatherIsSunny);
    const ruleSet = { v: 1, rules: [rule({ when: { type: 'sunny', city: 'Pune' } })] };
    expect(checkRuleSet(ruleSet, custom).issues).toEqual([]);
    expect(checkRuleSet(ruleSet, registries).issues[0]?.message).toBe('unknown condition type sunny');
  });

  it('refuses duplicate and malformed types', () => {
    const custom = createDefaultRegistries();
    const always: ConditionStrategy = {
      params: {},
      evaluate: () => ({ passed: true, reason: describeText('condition.always', 'Always') }),
      describe: () => describeText('condition.always', 'Always'),
    };
    expect(() => custom.conditions.register('invoice_total', always)).toThrow(/Duplicate/);
    expect(() => custom.conditions.register('Bad-Type', always)).toThrow(/Invalid/);
    expect(custom.conditions.types()).toContain('invoice_total');
    expect(custom.actions.entries().map(([t]) => t)).toEqual([...custom.actions.types()]);
  });
});
