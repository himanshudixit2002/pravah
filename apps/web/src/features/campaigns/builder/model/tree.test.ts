import { describe, expect, it } from 'vitest';
import { fromRuleSet, toRuleSet } from './dsl';
import { TEMPLATE_RULES } from './test-fixtures';
import {
  addRule,
  createIdFactory,
  duplicateRule,
  findCondition,
  insertAction,
  insertCondition,
  moveAction,
  moveCondition,
  moveRule,
  newRule,
  nextRuleId,
  removeAction,
  removeCondition,
  removeRule,
  setGroupKind,
  sortByPriority,
  unwrapNot,
  updateActionParams,
  updateLeafParams,
  updateRule,
  wrapInNot,
  type GroupNode,
  type LeafNode,
  type RulesModel,
} from './tree';

const leaf = (id: string, type: string, params: Record<string, unknown> = {}): LeafNode => ({
  id,
  kind: 'leaf',
  type,
  params,
});

function model(): RulesModel {
  return {
    rules: [
      {
        id: 'r1',
        ruleId: 'first',
        name: 'First',
        priority: 20,
        stopProcessing: false,
        when: {
          id: 'g1',
          kind: 'all',
          children: [
            leaf('l1', 'invoice_total', { gte: '50000' }),
            { id: 'g2', kind: 'any', children: [leaf('l2', 'first_purchase')] },
          ],
        },
        then: [
          { id: 'a1', type: 'issue_voucher', params: { value: '10000' } },
          { id: 'a2', type: 'draw_entries', params: { entries: 1 } },
        ],
      },
      {
        id: 'r2',
        ruleId: 'second',
        name: 'Second',
        priority: 10,
        stopProcessing: false,
        when: leaf('l3', 'birthday'),
        then: [],
      },
    ],
  };
}

function ruleAt(m: RulesModel, index: number) {
  const rule = m.rules[index];
  if (!rule) throw new Error(`no rule at ${index}`);
  return rule;
}

const childIds = (m: RulesModel, groupId: string) =>
  (findCondition(m, groupId) as GroupNode).children.map((child) => child.id);

describe('builder tree operations', () => {
  it('inserts a condition into a group at a position', () => {
    const next = insertCondition(
      model(),
      { kind: 'group', groupId: 'g1', index: 1 },
      leaf('x', 'branch'),
      createIdFactory('w'),
    );
    expect(childIds(next, 'g1')).toEqual(['l1', 'x', 'g2']);
  });

  it('wraps a single-leaf rule condition in an "all" group when another is dropped on it', () => {
    const next = insertCondition(
      model(),
      { kind: 'root', ruleBlockId: 'r2' },
      leaf('x', 'branch'),
      createIdFactory('w'),
    );
    const when = next.rules[1]?.when as GroupNode;
    expect(when).toMatchObject({ id: 'w1', kind: 'all' });
    expect(when.children.map((child) => child.id)).toEqual(['l3', 'x']);
  });

  it('appends to the root group and fills an empty rule', () => {
    const appended = insertCondition(model(), { kind: 'root', ruleBlockId: 'r1' }, leaf('x', 'branch'), createIdFactory());
    expect(childIds(appended, 'g1')).toEqual(['l1', 'g2', 'x']);
    const empty: RulesModel = { rules: [{ ...ruleAt(model(), 1), when: null }] };
    const filled = insertCondition(empty, { kind: 'root', ruleBlockId: 'r2' }, leaf('x', 'branch'), createIdFactory());
    expect(filled.rules[0]?.when).toEqual(leaf('x', 'branch'));
  });

  it('fills an empty "not" and wraps when it already holds a condition', () => {
    const withNot = wrapInNot(model(), 'l1', createIdFactory('not'));
    expect(findCondition(withNot, 'not1')).toMatchObject({ kind: 'not', child: { id: 'l1' } });
    const doubled = insertCondition(withNot, { kind: 'not', notId: 'not1' }, leaf('x', 'branch'), createIdFactory('w'));
    expect(findCondition(doubled, 'not1')).toMatchObject({
      kind: 'not',
      child: { id: 'w1', kind: 'all', children: [{ id: 'l1' }, { id: 'x' }] },
    });
    expect(findCondition(unwrapNot(withNot, 'not1'), 'not1')).toBeUndefined();
    expect(childIds(unwrapNot(withNot, 'not1'), 'g1')).toEqual(['l1', 'g2']);
  });

  it('moves a condition between groups and within a group', () => {
    const across = moveCondition(model(), 'l1', { kind: 'group', groupId: 'g2', index: 0 }, createIdFactory());
    expect(childIds(across, 'g1')).toEqual(['g2']);
    expect(childIds(across, 'g2')).toEqual(['l1', 'l2']);
    const within = moveCondition(model(), 'l1', { kind: 'group', groupId: 'g1', index: 2 }, createIdFactory());
    expect(childIds(within, 'g1')).toEqual(['g2', 'l1']);
  });

  it('refuses to move a group into itself or its descendants', () => {
    const original = model();
    expect(moveCondition(original, 'g1', { kind: 'group', groupId: 'g2', index: 0 }, createIdFactory())).toBe(original);
    expect(moveCondition(original, 'g2', { kind: 'group', groupId: 'g2', index: 0 }, createIdFactory())).toBe(original);
  });

  it('moves a condition to another rule', () => {
    const next = moveCondition(model(), 'g2', { kind: 'root', ruleBlockId: 'r2' }, createIdFactory('w'));
    expect(childIds(next, 'g1')).toEqual(['l1']);
    expect((next.rules[1]?.when as GroupNode).children.map((child) => child.id)).toEqual(['l3', 'g2']);
  });

  it('removes conditions anywhere, leaving an empty group behind', () => {
    const next = removeCondition(model(), 'l2');
    expect(childIds(next, 'g2')).toEqual([]);
    expect(removeCondition(model(), 'l3').rules[1]?.when).toBeNull();
  });

  it('edits leaf parameters, dropping cleared ones', () => {
    const next = updateLeafParams(model(), 'l1', { gte: '50000', lt: undefined, lte: '90000' });
    expect((findCondition(next, 'l1') as LeafNode).params).toEqual({ gte: '50000', lte: '90000' });
  });

  it('switches a group between all and any', () => {
    expect(findCondition(setGroupKind(model(), 'g1', 'any'), 'g1')?.kind).toBe('any');
  });

  it('inserts, moves, edits and removes actions', () => {
    const inserted = insertAction(model(), 'r2', 0, { id: 'a3', type: 'free_delivery', params: {} });
    expect(inserted.rules[1]?.then.map((a) => a.id)).toEqual(['a3']);
    const moved = moveAction(inserted, 'a1', 'r2', 1);
    expect(moved.rules[0]?.then.map((a) => a.id)).toEqual(['a2']);
    expect(moved.rules[1]?.then.map((a) => a.id)).toEqual(['a3', 'a1']);
    const edited = updateActionParams(moved, 'a1', { value: '25000', tierKey: 'gold' });
    expect(edited.rules[1]?.then[1]?.params).toEqual({ value: '25000', tierKey: 'gold' });
    expect(removeAction(edited, 'a3').rules[1]?.then.map((a) => a.id)).toEqual(['a1']);
  });

  it('reorders rules and renumbers priorities so the canvas reads in evaluation order', () => {
    const swapped = moveRule(model(), 'r2', 0);
    expect(swapped.rules.map((rule) => [rule.id, rule.priority])).toEqual([
      ['r2', 20],
      ['r1', 10],
    ]);
  });

  it('keeps priorities that already descend in the new order', () => {
    const three = addRule(model(), { ...ruleAt(model(), 1), id: 'r3', ruleId: 'third', priority: 5 });
    const moved = moveRule(three, 'r3', 2);
    expect(moved.rules.map((rule) => rule.priority)).toEqual([20, 10, 5]);
  });

  it('sorts rules by priority after a priority is typed in, keeping ties in place', () => {
    const edited = updateRule(model(), 'r2', { priority: 50 });
    expect(sortByPriority(edited).rules.map((rule) => rule.id)).toEqual(['r2', 'r1']);
    const tie = updateRule(model(), 'r2', { priority: 20 });
    expect(sortByPriority(tie)).toBe(tie);
  });

  it('creates new rules below the others with unique rule ids', () => {
    const ids = createIdFactory('n');
    const first = newRule(model(), 'New', ids);
    expect(first).toMatchObject({ ruleId: 'rule-3', priority: 0, when: { kind: 'all', children: [] } });
    const added = addRule(model(), first);
    expect(nextRuleId(added)).toBe('rule-4');
    expect(newRule({ rules: [] }, 'Only', ids).priority).toBe(10);
    expect(removeRule(added, first.id).rules).toHaveLength(2);
  });

  it('duplicates a rule below the original with fresh ids', () => {
    const { model: copied, copyId } = duplicateRule(model(), 'r1', 'First (copy)', createIdFactory('c'));
    expect(copied.rules.map((rule) => rule.id)).toEqual(['r1', 'c1', 'r2']);
    const copy = copied.rules[1];
    expect(copyId).toBe('c1');
    expect(copy).toMatchObject({ name: 'First (copy)', ruleId: 'copy-3', priority: 19 });
    expect((copy?.when as GroupNode).children.map((child) => child.id)).toEqual(['c3', 'c4']);
    expect(copy?.then.map((action) => action.params)).toEqual([{ value: '10000' }, { entries: 1 }]);
    expect(duplicateRule(model(), 'missing', 'x', createIdFactory()).copyId).toBeNull();
  });

  it('never mutates the model it was given', () => {
    const { model: original } = fromRuleSet(TEMPLATE_RULES.tiered_spend, createIdFactory());
    const before = JSON.stringify(toRuleSet(original));
    const firstLeaf = ((original.rules[0]?.when as GroupNode).children[0] as LeafNode).id;
    updateLeafParams(original, firstLeaf, { gte: '1' });
    moveRule(original, original.rules[2]?.id ?? '', 0);
    removeAction(original, original.rules[0]?.then[0]?.id ?? '');
    expect(JSON.stringify(toRuleSet(original))).toBe(before);
  });
});
