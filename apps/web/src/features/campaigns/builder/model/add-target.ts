import { type DragSource, type DropZone } from './drop';
import {
  findCondition,
  findRule,
  isGroup,
  ruleOfNode,
  type ConditionNode,
  type RuleBlock,
  type RulesModel,
} from './tree';

/** Where a node sits: in a group at an index, inside a "not", or at the root of a rule. */
export type NodeParent =
  | { readonly kind: 'group'; readonly groupId: string; readonly index: number }
  | { readonly kind: 'not'; readonly notId: string }
  | { readonly kind: 'root'; readonly ruleBlockId: string };

function parentIn(node: ConditionNode, id: string): NodeParent | null {
  if (isGroup(node)) {
    const index = node.children.findIndex((child) => child.id === id);
    if (index !== -1) return { kind: 'group', groupId: node.id, index };
    for (const child of node.children) {
      const found = parentIn(child, id);
      if (found) return found;
    }
    return null;
  }
  if (node.kind === 'not' && node.child) {
    if (node.child.id === id) return { kind: 'not', notId: node.id };
    return parentIn(node.child, id);
  }
  return null;
}

export function parentOf(model: RulesModel, id: string): NodeParent | null {
  for (const rule of model.rules) {
    if (rule.when === null) continue;
    if (rule.when.id === id) return { kind: 'root', ruleBlockId: rule.id };
    const found = parentIn(rule.when, id);
    if (found) return found;
  }
  return null;
}

function conditionZoneForRule(rule: RuleBlock): DropZone {
  if (rule.when !== null && isGroup(rule.when)) {
    return {
      kind: 'condition',
      target: { kind: 'group', groupId: rule.when.id, index: rule.when.children.length },
    };
  }
  return { kind: 'condition', target: { kind: 'root', ruleBlockId: rule.id } };
}

/**
 * Where a palette item clicked (instead of dragged) goes, given the selection: into the selected
 * group or "not", next to the selected condition, at the end of the selected rule's conditions or
 * rewards, else into the last rule. `null` means there is no rule yet (the builder adds one first).
 */
export function zoneForAdd(
  model: RulesModel,
  selectedId: string | null,
  source: DragSource,
): DropZone | null {
  const isAction = source.kind === 'palette-action';
  const rule =
    (selectedId !== null ? (findRule(model, selectedId) ?? ruleOfNode(model, selectedId)) : undefined) ??
    model.rules[model.rules.length - 1];
  if (!rule) return null;
  if (isAction) return { kind: 'actions', ruleBlockId: rule.id, index: rule.then.length };
  const selected = selectedId !== null ? findCondition(model, selectedId) : undefined;
  if (selected && isGroup(selected)) {
    return {
      kind: 'condition',
      target: { kind: 'group', groupId: selected.id, index: selected.children.length },
    };
  }
  if (selected && selected.kind === 'not') {
    return { kind: 'condition', target: { kind: 'not', notId: selected.id } };
  }
  if (selected) {
    const parent = parentOf(model, selected.id);
    if (parent?.kind === 'group') {
      return {
        kind: 'condition',
        target: { kind: 'group', groupId: parent.groupId, index: parent.index + 1 },
      };
    }
    if (parent?.kind === 'not') return { kind: 'condition', target: { kind: 'not', notId: parent.notId } };
  }
  return conditionZoneForRule(rule);
}
