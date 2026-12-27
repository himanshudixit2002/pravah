import { describe, expect, it } from 'vitest';
import {
  accepts,
  applyDrop,
  decodeSource,
  decodeZone,
  encodeSource,
  encodeZone,
  type DragSource,
  type DropZone,
} from './drop';
import { TEST_CATALOG } from './test-fixtures';
import { createIdFactory, findCondition, type GroupNode, type RulesModel } from './tree';

function model(): RulesModel {
  return {
    rules: [
      {
        id: 'r1',
        ruleId: 'one',
        name: 'One',
        priority: 20,
        stopProcessing: false,
        when: {
          id: 'g1',
          kind: 'all',
          children: [
            { id: 'l1', kind: 'leaf', type: 'invoice_total', params: { gte: '100' } },
            { id: 'l2', kind: 'leaf', type: 'first_purchase', params: {} },
          ],
        },
        then: [
          { id: 'a1', type: 'issue_voucher', params: { value: '100' } },
          { id: 'a2', type: 'free_delivery', params: {} },
        ],
      },
      {
        id: 'r2',
        ruleId: 'two',
        name: 'Two',
        priority: 10,
        stopProcessing: false,
        when: null,
        then: [],
      },
    ],
  };
}

const drop = (source: DragSource, zone: DropZone) =>
  applyDrop(model(), source, zone, TEST_CATALOG, createIdFactory('new'));

describe('builder drag and drop', () => {
  it('encodes and decodes sources and zones', () => {
    const sources: DragSource[] = [
      { kind: 'palette-condition', type: 'branch' },
      { kind: 'palette-action', type: 'grant_points' },
      { kind: 'palette-group', group: 'not' },
      { kind: 'condition', id: 'l1' },
      { kind: 'action', id: 'a1' },
      { kind: 'rule', id: 'r1' },
    ];
    for (const source of sources) expect(decodeSource(encodeSource(source))).toEqual(source);
    const zones: DropZone[] = [
      { kind: 'condition', target: { kind: 'group', groupId: 'g1', index: 2 } },
      { kind: 'condition', target: { kind: 'not', notId: 'n1' } },
      { kind: 'condition', target: { kind: 'root', ruleBlockId: 'r2' } },
      { kind: 'actions', ruleBlockId: 'r1', index: 0 },
      { kind: 'rule-slot', index: 1 },
    ];
    for (const zone of zones) expect(decodeZone(encodeZone(zone))).toEqual(zone);
    expect(decodeSource('drag:{"kind":"palette-group","group":"xor"}')).toBeNull();
    expect(decodeSource('drag:not json')).toBeNull();
    expect(decodeZone('drop:{"kind":"actions","ruleBlockId":"r1","index":-1}')).toBeNull();
    expect(decodeZone(42)).toBeNull();
  });

  it('only lets each kind of block into its own kind of zone', () => {
    const actions: DropZone = { kind: 'actions', ruleBlockId: 'r1', index: 0 };
    const conditions: DropZone = { kind: 'condition', target: { kind: 'root', ruleBlockId: 'r1' } };
    expect(accepts(actions, { kind: 'palette-action', type: 'grant_points' })).toBe(true);
    expect(accepts(actions, { kind: 'palette-condition', type: 'branch' })).toBe(false);
    expect(accepts(conditions, { kind: 'action', id: 'a1' })).toBe(false);
    expect(accepts({ kind: 'rule-slot', index: 0 }, { kind: 'condition', id: 'l1' })).toBe(false);
    expect(drop({ kind: 'palette-action', type: 'grant_points' }, conditions)).toBeNull();
  });

  it('creates a leaf with its required starting values from a palette drop and selects it', () => {
    const result = drop(
      { kind: 'palette-condition', type: 'payment_method' },
      { kind: 'condition', target: { kind: 'group', groupId: 'g1', index: 0 } },
    );
    expect(result?.createdId).toBe('new1');
    expect(findCondition(result?.model ?? model(), 'new1')).toEqual({
      id: 'new1',
      kind: 'leaf',
      type: 'payment_method',
      params: {},
    });
    const withChoice = drop(
      { kind: 'palette-action', type: 'instant_win_play' },
      { kind: 'actions', ruleBlockId: 'r2', index: 0 },
    );
    expect(withChoice?.model.rules[1]?.then[0]).toEqual({
      id: 'new1',
      type: 'instant_win_play',
      params: { game: 'scratch_card' },
    });
  });

  it('creates empty groups and "not" blocks', () => {
    const any = drop({ kind: 'palette-group', group: 'any' }, { kind: 'condition', target: { kind: 'root', ruleBlockId: 'r2' } });
    expect(any?.model.rules[1]?.when).toEqual({ id: 'new1', kind: 'any', children: [] });
    const not = drop({ kind: 'palette-group', group: 'not' }, { kind: 'condition', target: { kind: 'root', ruleBlockId: 'r2' } });
    expect(not?.model.rules[1]?.when).toEqual({ id: 'new1', kind: 'not', child: null });
  });

  it('refuses unknown palette types', () => {
    expect(
      drop({ kind: 'palette-condition', type: 'astrology' }, { kind: 'condition', target: { kind: 'root', ruleBlockId: 'r2' } }),
    ).toBeNull();
    expect(drop({ kind: 'palette-action', type: 'teleport' }, { kind: 'actions', ruleBlockId: 'r2', index: 0 })).toBeNull();
  });

  it('moves conditions and treats a drop next to itself as no change', () => {
    const moved = drop({ kind: 'condition', id: 'l1' }, { kind: 'condition', target: { kind: 'group', groupId: 'g1', index: 2 } });
    expect((moved?.model.rules[0]?.when as GroupNode).children.map((c) => c.id)).toEqual(['l2', 'l1']);
    expect(drop({ kind: 'condition', id: 'l1' }, { kind: 'condition', target: { kind: 'group', groupId: 'g1', index: 0 } })).toBeNull();
    expect(drop({ kind: 'condition', id: 'l1' }, { kind: 'condition', target: { kind: 'group', groupId: 'g1', index: 1 } })).toBeNull();
    expect(drop({ kind: 'condition', id: 'g1' }, { kind: 'condition', target: { kind: 'group', groupId: 'g1', index: 0 } })).toBeNull();
    const toOther = drop({ kind: 'condition', id: 'l2' }, { kind: 'condition', target: { kind: 'root', ruleBlockId: 'r2' } });
    expect(toOther?.model.rules[1]?.when).toEqual({ id: 'l2', kind: 'leaf', type: 'first_purchase', params: {} });
  });

  it('moves actions within and across rules', () => {
    const down = drop({ kind: 'action', id: 'a1' }, { kind: 'actions', ruleBlockId: 'r1', index: 2 });
    expect(down?.model.rules[0]?.then.map((a) => a.id)).toEqual(['a2', 'a1']);
    expect(drop({ kind: 'action', id: 'a1' }, { kind: 'actions', ruleBlockId: 'r1', index: 1 })).toBeNull();
    const across = drop({ kind: 'action', id: 'a2' }, { kind: 'actions', ruleBlockId: 'r2', index: 0 });
    expect(across?.model.rules[1]?.then.map((a) => a.id)).toEqual(['a2']);
  });

  it('reorders rules through the slots between them', () => {
    const result = drop({ kind: 'rule', id: 'r1' }, { kind: 'rule-slot', index: 2 });
    expect(result?.model.rules.map((rule) => [rule.id, rule.priority])).toEqual([
      ['r2', 20],
      ['r1', 10],
    ]);
    expect(drop({ kind: 'rule', id: 'r1' }, { kind: 'rule-slot', index: 1 })).toBeNull();
    expect(drop({ kind: 'rule', id: 'r1' }, { kind: 'rule-slot', index: 0 })).toBeNull();
  });
});
