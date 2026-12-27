import { findAction, findCondition, findRule, type RulesModel } from './tree';

/**
 * The builder's editing state: the model, what is selected, and an undo history. Every edit is a
 * pure tree operation computed by the caller and committed with `edit`, so undo and redo restore
 * exact snapshots.
 */
export interface BuilderState {
  readonly model: RulesModel;
  readonly selectedId: string | null;
  readonly past: readonly RulesModel[];
  readonly future: readonly RulesModel[];
}

export type BuilderAction =
  | { readonly type: 'edit'; readonly model: RulesModel; readonly select?: string | null }
  | { readonly type: 'select'; readonly id: string | null }
  | { readonly type: 'undo' }
  | { readonly type: 'redo' };

export const HISTORY_LIMIT = 100;

export function initialBuilderState(model: RulesModel): BuilderState {
  return { model, selectedId: model.rules[0]?.id ?? null, past: [], future: [] };
}

/** True when the id names a rule, condition or action of the model. */
export function nodeExists(model: RulesModel, id: string): boolean {
  return (
    findRule(model, id) !== undefined ||
    findCondition(model, id) !== undefined ||
    findAction(model, id) !== undefined
  );
}

function keepSelection(model: RulesModel, id: string | null): string | null {
  return id !== null && nodeExists(model, id) ? id : null;
}

export function builderReducer(state: BuilderState, action: BuilderAction): BuilderState {
  switch (action.type) {
    case 'edit': {
      if (action.model === state.model) {
        return action.select === undefined
          ? state
          : { ...state, selectedId: keepSelection(state.model, action.select) };
      }
      return {
        model: action.model,
        selectedId: keepSelection(
          action.model,
          action.select === undefined ? state.selectedId : action.select,
        ),
        past: [...state.past, state.model].slice(-HISTORY_LIMIT),
        future: [],
      };
    }
    case 'select':
      return { ...state, selectedId: keepSelection(state.model, action.id) };
    case 'undo': {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return {
        model: previous,
        selectedId: keepSelection(previous, state.selectedId),
        past: state.past.slice(0, -1),
        future: [state.model, ...state.future],
      };
    }
    case 'redo': {
      const [next, ...rest] = state.future;
      if (!next) return state;
      return {
        model: next,
        selectedId: keepSelection(next, state.selectedId),
        past: [...state.past, state.model],
        future: rest,
      };
    }
  }
}
