import { describe, expect, it } from 'vitest';
import { findAction, findCondition } from './catalog';
import { TEST_CATALOG } from './test-fixtures';
import { type RuleBlock, type RulesModel } from './tree';
import { checkNode, checkParamValue, checkRange, validateModel } from './validate';

const UUID = '0b6f9c55-6c1f-4b5c-9a4b-1f2f0a9c1d10';
const OTHER_UUID = '2d2a6b1c-07a3-4d6e-8c51-3c5d1e0f7a22';

function rule(overrides: Partial<RuleBlock> = {}): RuleBlock {
  return {
    id: 'r1',
    ruleId: 'r1',
    name: 'Rule',
    priority: 10,
    stopProcessing: false,
    when: {
      id: 'g1',
      kind: 'all',
      children: [{ id: 'l1', kind: 'leaf', type: 'invoice_total', params: { gte: '100000' } }],
    },
    then: [{ id: 'a1', type: 'issue_voucher', params: { value: '10000' } }],
    ...overrides,
  };
}

const codes = (model: RulesModel) => validateModel(model, TEST_CATALOG).map((i) => [i.nodeId, i.code, i.param]);

function conditionSpec(type: string) {
  const entry = findCondition(TEST_CATALOG, type);
  if (!entry) throw new Error(type);
  return entry.params;
}

function actionSpec(type: string) {
  const entry = findAction(TEST_CATALOG, type);
  if (!entry) throw new Error(type);
  return entry.params;
}

describe('parameter checks (the rewards ParamSpec rules)', () => {
  it('accepts money as non-negative integer minor units within the cap', () => {
    expect(checkParamValue({ kind: 'money' }, '0')).toBeNull();
    expect(checkParamValue({ kind: 'money' }, '100000000000')).toBeNull();
    expect(checkParamValue({ kind: 'money' }, '100000000001')).toMatchObject({ code: 'param_money' });
    expect(checkParamValue({ kind: 'money' }, '12.50')).toMatchObject({ code: 'param_money' });
    expect(checkParamValue({ kind: 'money' }, 100)).toMatchObject({ code: 'param_money' });
  });

  it('checks integers, lists and choices against their bounds', () => {
    expect(checkParamValue({ kind: 'int', min: 1, max: 10 }, 0)).toEqual({
      code: 'param_int',
      values: { min: 1, max: 10 },
    });
    expect(checkParamValue({ kind: 'int', min: 1, max: 10 }, 2.5)).not.toBeNull();
    expect(checkParamValue({ kind: 'ints', min: 1, max: 7, minItems: 1, maxItems: 7 }, [6, 6])).not.toBeNull();
    expect(checkParamValue({ kind: 'ints', min: 1, max: 7, minItems: 1, maxItems: 7 }, [6, 7])).toBeNull();
    expect(checkParamValue({ kind: 'uuids', min: 1, max: 2 }, [UUID, UUID])).not.toBeNull();
    expect(checkParamValue({ kind: 'uuids', min: 1, max: 2 }, [UUID, OTHER_UUID])).toBeNull();
    expect(checkParamValue({ kind: 'enum', values: ['a'] }, 'b')).toMatchObject({ code: 'param_enum' });
    expect(checkParamValue({ kind: 'enums', values: ['a', 'b'], min: 1, max: 2 }, [])).not.toBeNull();
  });

  it('checks quantities, times, dates and patterned text', () => {
    expect(checkParamValue({ kind: 'quantity' }, '1.25')).toBeNull();
    expect(checkParamValue({ kind: 'quantity' }, '0')).toMatchObject({ code: 'param_quantity' });
    expect(checkParamValue({ kind: 'quantity' }, '1.2345')).not.toBeNull();
    expect(checkParamValue({ kind: 'time' }, '23:59')).toBeNull();
    expect(checkParamValue({ kind: 'time' }, '24:00')).not.toBeNull();
    expect(checkParamValue({ kind: 'date' }, '2026-02-29')).not.toBeNull();
    expect(checkParamValue({ kind: 'date' }, '2028-02-29')).toBeNull();
    const prefix = { kind: 'text', pattern: '^[A-Z0-9]{1,12}$', minLength: 1, maxLength: 12 } as const;
    expect(checkParamValue(prefix, 'DIWALI')).toBeNull();
    expect(checkParamValue(prefix, 'diwali')).toMatchObject({ code: 'param_text' });
  });

  it('reports missing required parameters and parameters the strategy does not take', () => {
    expect(checkNode('flat_discount', actionSpec('flat_discount'), { amoutn: '100' })).toEqual([
      { code: 'param_unknown', param: 'amoutn' },
      { code: 'param_required', param: 'amount' },
    ]);
  });
});

describe('strategy refinements', () => {
  it('applies the range rules of bill-total and visit conditions', () => {
    expect(checkRange({})).toEqual([{ code: 'range_missing' }]);
    expect(checkRange({ gte: '100', gt: '50' })).toEqual([{ code: 'range_two_lower' }]);
    expect(checkRange({ lte: '100', lt: '50' })).toEqual([{ code: 'range_two_upper' }]);
    expect(checkRange({ gte: '500', lt: '500' })).toEqual([{ code: 'range_empty' }]);
    expect(checkRange({ gte: '500', lte: '500' })).toEqual([]);
    expect(checkRange({ gte: 3, lt: 5 })).toEqual([]);
    expect(checkNode('invoice_total', conditionSpec('invoice_total'), {})).toEqual([{ code: 'range_missing' }]);
    expect(checkNode('lifetime_spend', conditionSpec('lifetime_spend'), { gt: '900', lt: '100' })).toEqual([
      { code: 'range_empty' },
    ]);
  });

  it('lets a visit condition use either a bound or "every"', () => {
    const spec = conditionSpec('visit_count');
    expect(checkNode('visit_count', spec, {})).toEqual([{ code: 'needs_bound_or_every' }]);
    expect(checkNode('visit_count', spec, { every: 5 })).toEqual([]);
    expect(checkNode('visit_count', spec, { gte: 3, gt: 2 })).toEqual([{ code: 'range_two_lower' }]);
  });

  it('needs products or categories for "items purchased"', () => {
    const spec = conditionSpec('items_purchased');
    expect(checkNode('items_purchased', spec, { minQuantity: '2' })).toEqual([{ code: 'needs_items' }]);
    expect(checkNode('items_purchased', spec, { categoryIds: [UUID] })).toEqual([]);
  });

  it('rejects equal times and reversed dates', () => {
    expect(checkNode('time_of_day', conditionSpec('time_of_day'), { from: '10:00', to: '10:00' })).toEqual([
      { code: 'times_equal' },
    ]);
    expect(
      checkNode('date_range', conditionSpec('date_range'), { from: '2026-11-10', to: '2026-11-01' }),
    ).toEqual([{ code: 'dates_reversed' }]);
  });

  it('needs a positive flat discount and a voucher value or gift', () => {
    expect(checkNode('flat_discount', actionSpec('flat_discount'), { amount: '0' })).toEqual([
      { code: 'param_positive', param: 'amount' },
    ]);
    expect(checkNode('issue_voucher', actionSpec('issue_voucher'), { validDays: 10 })).toEqual([
      { code: 'needs_value_or_gift' },
    ]);
    expect(checkNode('issue_voucher', actionSpec('issue_voucher'), { value: '0' })).toEqual([
      { code: 'param_positive', param: 'value' },
    ]);
    expect(checkNode('issue_voucher', actionSpec('issue_voucher'), { giftId: UUID })).toEqual([]);
  });

  it('needs exactly one of a fixed count or a per-amount step for entries and points', () => {
    expect(checkNode('draw_entries', actionSpec('draw_entries'), {})).toEqual([
      { code: 'one_of', values: { a: 'entries', b: 'perAmount' } },
    ]);
    expect(checkNode('draw_entries', actionSpec('draw_entries'), { entries: 2, perAmount: '50000' })).toEqual([
      { code: 'one_of', values: { a: 'entries', b: 'perAmount' } },
    ]);
    expect(checkNode('grant_points', actionSpec('grant_points'), { perAmount: '0' })).toEqual([
      { code: 'param_positive', param: 'perAmount' },
    ]);
    expect(checkNode('grant_points', actionSpec('grant_points'), { points: 50 })).toEqual([]);
  });

  it('checks parameters before refinements, like the domain', () => {
    expect(checkNode('draw_entries', actionSpec('draw_entries'), { entries: 0 })).toEqual([
      { code: 'param_int', param: 'entries', values: { min: 1, max: 1000 } },
    ]);
  });
});

describe('model validation', () => {
  it('finds nothing wrong with a complete rule', () => {
    expect(codes({ rules: [rule()] })).toEqual([]);
  });

  it('accepts an empty draft rule set', () => {
    expect(codes({ rules: [] })).toEqual([]);
  });

  it('points at the empty group, the missing actions and the rule fields', () => {
    const issues = codes({
      rules: [
        rule({
          name: '  ',
          priority: 1001,
          ruleId: 'Bad Id',
          when: { id: 'g1', kind: 'all', children: [] },
          then: [],
        }),
      ],
    });
    expect(issues).toEqual([
      ['r1', 'rule_name', 'name'],
      ['r1', 'rule_priority', 'priority'],
      ['r1', 'rule_id', 'id'],
      ['g1', 'group_empty', undefined],
      ['r1', 'actions_missing', undefined],
    ]);
  });

  it('flags rules without a condition, empty "not" groups and unknown types', () => {
    expect(codes({ rules: [rule({ when: null })] })).toEqual([['r1', 'condition_missing', undefined]]);
    expect(codes({ rules: [rule({ when: { id: 'n1', kind: 'not', child: null } })] })).toEqual([
      ['n1', 'not_empty', undefined],
    ]);
    expect(
      codes({
        rules: [rule({ then: [{ id: 'a9', type: 'teleport', params: {} }] })],
      }),
    ).toEqual([['a9', 'type_unknown', undefined]]);
  });

  it('flags duplicate rule ids on the later rule', () => {
    expect(codes({ rules: [rule(), rule({ id: 'r2' })] })).toEqual([['r2', 'rule_id_duplicate', 'id']]);
  });

  it('enforces the DSL size limits', () => {
    const many = Array.from({ length: 21 }, (_, i) => ({
      id: `l${i}`,
      kind: 'leaf' as const,
      type: 'first_purchase',
      params: {},
    }));
    expect(codes({ rules: [rule({ when: { id: 'g1', kind: 'all', children: many } })] })).toEqual([
      ['g1', 'group_too_large', undefined],
    ]);
    let deep: RuleBlock['when'] = { id: 'leaf', kind: 'leaf', type: 'first_purchase', params: {} };
    for (let i = 0; i < 6; i += 1) deep = { id: `d${i}`, kind: 'all', children: [deep] };
    expect(codes({ rules: [rule({ when: deep })] })).toEqual([['r1', 'too_deep', undefined]]);
    const actions = Array.from({ length: 11 }, (_, i) => ({
      id: `a${i}`,
      type: 'free_delivery',
      params: {},
    }));
    expect(codes({ rules: [rule({ then: actions })] })).toEqual([['r1', 'actions_too_many', undefined]]);
  });
});
