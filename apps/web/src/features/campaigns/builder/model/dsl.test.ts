import { describe, expect, it } from 'vitest';
import { fromRuleSet, toRuleSet } from './dsl';
import { TEMPLATE_RULES, TEST_CATALOG } from './test-fixtures';
import { createIdFactory, type GroupNode } from './tree';
import { validateModel } from './validate';

describe('rule DSL conversion', () => {
  it.each(Object.entries(TEMPLATE_RULES))(
    'round-trips the %s template exactly and finds nothing to fix in it',
    (_key, rules) => {
      const parsed = fromRuleSet(rules, createIdFactory());
      expect(parsed.problems).toEqual([]);
      expect(toRuleSet(parsed.model)).toEqual(rules);
      expect(validateModel(parsed.model, TEST_CATALOG)).toEqual([]);
    },
  );

  it('gives every node its own id', () => {
    const { model } = fromRuleSet(TEMPLATE_RULES.tiered_spend, createIdFactory());
    const ids: string[] = [];
    for (const rule of model.rules) {
      ids.push(rule.id, ...rule.then.map((action) => action.id));
      const when = rule.when as GroupNode;
      ids.push(when.id, ...when.children.map((child) => child.id));
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps nested any / not groups and leaf parameters as stored', () => {
    const rules = {
      v: 1,
      rules: [
        {
          id: 'weekend-upi',
          name: 'Weekend UPI',
          priority: 5,
          when: {
            all: [
              { any: [{ type: 'day_of_week', days: [6, 7] }, { type: 'time_of_day', from: '18:00', to: '22:00' }] },
              { not: { type: 'first_purchase' } },
              { type: 'payment_method', methods: ['upi'] },
            ],
          },
          then: [{ type: 'grant_points', perAmount: '10000', pointsPerStep: 5 }],
        },
      ],
    };
    const parsed = fromRuleSet(rules, createIdFactory());
    expect(parsed.problems).toEqual([]);
    expect(toRuleSet(parsed.model)).toEqual(rules);
    const when = parsed.model.rules[0]?.when as GroupNode;
    expect(when.children.map((child) => child.kind)).toEqual(['any', 'not', 'leaf']);
  });

  it('keeps a leaf at the root of a rule as a leaf', () => {
    const rules = {
      v: 1,
      rules: [
        {
          id: 'r',
          name: 'R',
          priority: 1,
          when: { type: 'first_purchase' },
          then: [{ type: 'free_delivery' }],
        },
      ],
    };
    expect(toRuleSet(fromRuleSet(rules, createIdFactory()).model)).toEqual(rules);
  });

  it('writes an explicit stopProcessing false as the omitted default', () => {
    const rules = {
      v: 1,
      rules: [
        {
          id: 'r',
          name: 'R',
          priority: 1,
          when: { all: [{ type: 'first_purchase' }] },
          then: [{ type: 'free_delivery' }],
          stopProcessing: false,
        },
      ],
    };
    const written = toRuleSet(fromRuleSet(rules, createIdFactory()).model);
    expect(written.rules[0]).not.toHaveProperty('stopProcessing');
  });

  it('reports what it cannot read instead of throwing', () => {
    const parsed = fromRuleSet(
      {
        v: 2,
        rules: [
          { id: 'ok', name: 'Ok', priority: 1, when: { all: ['oops', { type: 'first_purchase' }] }, then: [42] },
          'not a rule',
        ],
      },
      createIdFactory(),
    );
    expect(parsed.problems).toEqual(['v', 'rules[0].when.all[0]', 'rules[0].then[0]', 'rules[1]']);
    expect(parsed.model.rules).toHaveLength(1);
    expect((parsed.model.rules[0]?.when as GroupNode).children).toHaveLength(1);
    expect(parsed.model.rules[0]?.then).toEqual([]);
  });

  it('opens a campaign without rules as an empty model', () => {
    expect(fromRuleSet(null, createIdFactory())).toEqual({ model: { rules: [] }, problems: [] });
    expect(fromRuleSet({ v: 1, rules: [] }, createIdFactory()).problems).toEqual([]);
    expect(fromRuleSet('garbage', createIdFactory()).problems).toEqual(['']);
  });
});
