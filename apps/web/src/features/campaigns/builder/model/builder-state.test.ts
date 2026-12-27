import { describe, expect, it } from 'vitest';
import { HISTORY_LIMIT, builderReducer, initialBuilderState } from './builder-state';
import { fromRuleSet } from './dsl';
import { TEMPLATE_RULES } from './test-fixtures';
import { createIdFactory, removeAction, removeRule, updateRule } from './tree';

const { model } = fromRuleSet(TEMPLATE_RULES.tiered_spend, createIdFactory());
const gold = model.rules[0];

describe('builder editing state', () => {
  it('selects the first rule to start with', () => {
    expect(initialBuilderState(model).selectedId).toBe(gold?.id);
    expect(initialBuilderState({ rules: [] }).selectedId).toBeNull();
  });

  it('records edits for undo and redo', () => {
    let state = initialBuilderState(model);
    state = builderReducer(state, { type: 'edit', model: updateRule(state.model, gold?.id ?? '', { name: 'Platinum' }) });
    expect(state.model.rules[0]?.name).toBe('Platinum');
    state = builderReducer(state, { type: 'undo' });
    expect(state.model).toBe(model);
    expect(state.future).toHaveLength(1);
    state = builderReducer(state, { type: 'redo' });
    expect(state.model.rules[0]?.name).toBe('Platinum');
    expect(builderReducer(initialBuilderState(model), { type: 'undo' })).toEqual(initialBuilderState(model));
  });

  it('clears the redo stack on a new edit and caps the history', () => {
    let state = initialBuilderState(model);
    for (let i = 0; i < HISTORY_LIMIT + 5; i += 1) {
      state = builderReducer(state, { type: 'edit', model: updateRule(state.model, gold?.id ?? '', { priority: 100 + i }) });
    }
    expect(state.past).toHaveLength(HISTORY_LIMIT);
    state = builderReducer(state, { type: 'undo' });
    state = builderReducer(state, { type: 'edit', model: updateRule(state.model, gold?.id ?? '', { name: 'X' }) });
    expect(state.future).toEqual([]);
  });

  it('drops a selection whose node no longer exists and selects created nodes', () => {
    const actionId = gold?.then[0]?.id ?? '';
    let state = builderReducer(initialBuilderState(model), { type: 'select', id: actionId });
    expect(state.selectedId).toBe(actionId);
    state = builderReducer(state, { type: 'edit', model: removeAction(state.model, actionId) });
    expect(state.selectedId).toBeNull();
    state = builderReducer(state, { type: 'select', id: 'missing' });
    expect(state.selectedId).toBeNull();
    const silver = model.rules[1]?.id ?? '';
    state = builderReducer(state, { type: 'edit', model: removeRule(state.model, gold?.id ?? ''), select: silver });
    expect(state.selectedId).toBe(silver);
  });

  it('ignores an edit that changes nothing', () => {
    const state = initialBuilderState(model);
    expect(builderReducer(state, { type: 'edit', model })).toBe(state);
  });
});
