import { describe, expect, it } from 'vitest';
import { parentOf, zoneForAdd } from './add-target';
import { type DragSource } from './drop';
import { type RulesModel } from './tree';

const model: RulesModel = {
  rules: [
    {
      id: 'r1',
      ruleId: 'one',
      name: 'One',
      priority: 2,
      stopProcessing: false,
      when: {
        id: 'g1',
        kind: 'all',
        children: [
          { id: 'l1', kind: 'leaf', type: 'invoice_total', params: {} },
          { id: 'n1', kind: 'not', child: { id: 'l2', kind: 'leaf', type: 'first_purchase', params: {} } },
        ],
      },
      then: [{ id: 'a1', type: 'issue_voucher', params: {} }],
    },
    {
      id: 'r2',
      ruleId: 'two',
      name: 'Two',
      priority: 1,
      stopProcessing: false,
      when: { id: 'l3', kind: 'leaf', type: 'birthday', params: {} },
      then: [],
    },
  ],
};

const condition: DragSource = { kind: 'palette-condition', type: 'branch' };
const action: DragSource = { kind: 'palette-action', type: 'grant_points' };

describe('click-to-add targets', () => {
  it('finds the parent of any node', () => {
    expect(parentOf(model, 'g1')).toEqual({ kind: 'root', ruleBlockId: 'r1' });
    expect(parentOf(model, 'n1')).toEqual({ kind: 'group', groupId: 'g1', index: 1 });
    expect(parentOf(model, 'l2')).toEqual({ kind: 'not', notId: 'n1' });
    expect(parentOf(model, 'l3')).toEqual({ kind: 'root', ruleBlockId: 'r2' });
    expect(parentOf(model, 'nope')).toBeNull();
  });

  it('adds conditions into the selected group, next to the selected condition or into a "not"', () => {
    expect(zoneForAdd(model, 'g1', condition)).toEqual({
      kind: 'condition',
      target: { kind: 'group', groupId: 'g1', index: 2 },
    });
    expect(zoneForAdd(model, 'l1', condition)).toEqual({
      kind: 'condition',
      target: { kind: 'group', groupId: 'g1', index: 1 },
    });
    expect(zoneForAdd(model, 'n1', condition)).toEqual({ kind: 'condition', target: { kind: 'not', notId: 'n1' } });
    expect(zoneForAdd(model, 'l2', condition)).toEqual({ kind: 'condition', target: { kind: 'not', notId: 'n1' } });
  });

  it('adds to the rule of a selected rule or reward, and to the last rule otherwise', () => {
    expect(zoneForAdd(model, 'r1', condition)).toEqual({
      kind: 'condition',
      target: { kind: 'group', groupId: 'g1', index: 2 },
    });
    expect(zoneForAdd(model, 'a1', condition)).toEqual({
      kind: 'condition',
      target: { kind: 'group', groupId: 'g1', index: 2 },
    });
    expect(zoneForAdd(model, null, condition)).toEqual({
      kind: 'condition',
      target: { kind: 'root', ruleBlockId: 'r2' },
    });
    expect(zoneForAdd(model, 'l3', condition)).toEqual({
      kind: 'condition',
      target: { kind: 'root', ruleBlockId: 'r2' },
    });
  });

  it('adds rewards at the end of the selected rule', () => {
    expect(zoneForAdd(model, 'l2', action)).toEqual({ kind: 'actions', ruleBlockId: 'r1', index: 1 });
    expect(zoneForAdd(model, null, action)).toEqual({ kind: 'actions', ruleBlockId: 'r2', index: 0 });
  });

  it('asks for a rule first when there is none', () => {
    expect(zoneForAdd({ rules: [] }, null, action)).toBeNull();
  });
});
