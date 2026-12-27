/**
 * The builder's working model of a rule set: the DSL tree plus a stable id on every node, so drag
 * and drop, selection and validation can point at a node however the tree is rearranged. Parameter
 * values are kept exactly as the DSL stores them (money as minor units in a string, quantities as
 * decimal strings), which keeps `toRuleSet(fromRuleSet(x))` exact. Every operation is pure and
 * returns a new model; invalid operations (moving a group into itself) return the model unchanged.
 */
export type GroupKind = 'all' | 'any';

export interface LeafNode {
  readonly id: string;
  readonly kind: 'leaf';
  readonly type: string;
  readonly params: Readonly<Record<string, unknown>>;
}

export interface GroupNode {
  readonly id: string;
  readonly kind: GroupKind;
  readonly children: readonly ConditionNode[];
}

export interface NotNode {
  readonly id: string;
  readonly kind: 'not';
  readonly child: ConditionNode | null;
}

export type ConditionNode = LeafNode | GroupNode | NotNode;

export interface ActionBlock {
  readonly id: string;
  readonly type: string;
  readonly params: Readonly<Record<string, unknown>>;
}

export interface RuleBlock {
  /** The builder's handle; never stored. */
  readonly id: string;
  /** The DSL rule id: stable once created, referenced by traces and grants. */
  readonly ruleId: string;
  readonly name: string;
  readonly priority: number;
  readonly stopProcessing: boolean;
  /** `null` while the rule has no condition yet (invalid until one is added). */
  readonly when: ConditionNode | null;
  readonly then: readonly ActionBlock[];
}

export interface RulesModel {
  readonly rules: readonly RuleBlock[];
}

export const EMPTY_MODEL: RulesModel = { rules: [] };

export type IdFactory = () => string;

/** Sequential ids (`n1`, `n2`...): deterministic in tests, unique within one builder session. */
export function createIdFactory(prefix = 'n'): IdFactory {
  let next = 0;
  return () => {
    next += 1;
    return `${prefix}${next}`;
  };
}

export function isGroup(node: ConditionNode): node is GroupNode {
  return node.kind === 'all' || node.kind === 'any';
}

/** Where a condition can be dropped. */
export type ConditionTarget =
  | { readonly kind: 'group'; readonly groupId: string; readonly index: number }
  | { readonly kind: 'not'; readonly notId: string }
  | { readonly kind: 'root'; readonly ruleBlockId: string };

// ------------------------------------------------------------------------------------- lookups

export function findRule(model: RulesModel, ruleBlockId: string): RuleBlock | undefined {
  return model.rules.find((rule) => rule.id === ruleBlockId);
}

function findInCondition(node: ConditionNode, id: string): ConditionNode | undefined {
  if (node.id === id) return node;
  if (isGroup(node)) {
    for (const child of node.children) {
      const found = findInCondition(child, id);
      if (found) return found;
    }
    return undefined;
  }
  if (node.kind === 'not' && node.child) return findInCondition(node.child, id);
  return undefined;
}

export function findCondition(model: RulesModel, id: string): ConditionNode | undefined {
  for (const rule of model.rules) {
    const found = rule.when ? findInCondition(rule.when, id) : undefined;
    if (found) return found;
  }
  return undefined;
}

export function findAction(
  model: RulesModel,
  actionId: string,
): { readonly rule: RuleBlock; readonly action: ActionBlock; readonly index: number } | undefined {
  for (const rule of model.rules) {
    const index = rule.then.findIndex((action) => action.id === actionId);
    const action = rule.then[index];
    if (action) return { rule, action, index };
  }
  return undefined;
}

/** The rule a condition or action node belongs to. */
export function ruleOfNode(model: RulesModel, nodeId: string): RuleBlock | undefined {
  return model.rules.find(
    (rule) =>
      rule.id === nodeId ||
      rule.then.some((action) => action.id === nodeId) ||
      (rule.when !== null && findInCondition(rule.when, nodeId) !== undefined),
  );
}

/** True when `id` is `ancestor` itself or lies anywhere beneath it. */
export function containsNode(ancestor: ConditionNode, id: string): boolean {
  return findInCondition(ancestor, id) !== undefined;
}

/** Depth of the deepest node (a lone leaf is 1, `all` of leaves is 2). */
export function depthOf(node: ConditionNode | null): number {
  if (node === null) return 0;
  if (isGroup(node)) return 1 + Math.max(0, ...node.children.map(depthOf));
  if (node.kind === 'not') return 1 + depthOf(node.child);
  return 1;
}

export function leafCount(node: ConditionNode | null): number {
  if (node === null) return 0;
  if (isGroup(node)) return node.children.reduce((sum, child) => sum + leafCount(child), 0);
  if (node.kind === 'not') return leafCount(node.child);
  return 1;
}

/** Every leaf of a condition, depth first. */
export function leavesOf(node: ConditionNode | null): readonly LeafNode[] {
  if (node === null) return [];
  if (isGroup(node)) return node.children.flatMap(leavesOf);
  if (node.kind === 'not') return leavesOf(node.child);
  return [node];
}

// ---------------------------------------------------------------------------- tree rewriting

function mapCondition(
  node: ConditionNode,
  visit: (node: ConditionNode) => ConditionNode | null,
): ConditionNode | null {
  const replaced = visit(node);
  if (replaced !== node) return replaced;
  if (isGroup(node)) {
    let changed = false;
    const children: ConditionNode[] = [];
    for (const child of node.children) {
      const next = mapCondition(child, visit);
      if (next !== child) changed = true;
      if (next !== null) children.push(next);
    }
    return changed ? { ...node, children } : node;
  }
  if (node.kind === 'not' && node.child) {
    const next = mapCondition(node.child, visit);
    return next === node.child ? node : { ...node, child: next };
  }
  return node;
}

function mapRules(model: RulesModel, visit: (rule: RuleBlock) => RuleBlock): RulesModel {
  let changed = false;
  const rules = model.rules.map((rule) => {
    const next = visit(rule);
    if (next !== rule) changed = true;
    return next;
  });
  return changed ? { rules } : model;
}

function mapConditions(
  model: RulesModel,
  visit: (node: ConditionNode) => ConditionNode | null,
): RulesModel {
  return mapRules(model, (rule) => {
    if (rule.when === null) return rule;
    const when = mapCondition(rule.when, visit);
    return when === rule.when ? rule : { ...rule, when };
  });
}

/** Removes a condition node (with everything beneath it) wherever it is. */
export function removeCondition(model: RulesModel, id: string): RulesModel {
  return mapConditions(model, (node) => (node.id === id ? null : node));
}

/**
 * Inserts a condition at a target. Dropping on a filled `not` or on a rule whose condition is a
 * single leaf wraps both in an "all" group, so nothing is ever replaced silently.
 */
export function insertCondition(
  model: RulesModel,
  target: ConditionTarget,
  node: ConditionNode,
  newId: IdFactory,
): RulesModel {
  switch (target.kind) {
    case 'root':
      return mapRules(model, (rule) => {
        if (rule.id !== target.ruleBlockId) return rule;
        if (rule.when === null) return { ...rule, when: node };
        if (isGroup(rule.when)) {
          return { ...rule, when: { ...rule.when, children: [...rule.when.children, node] } };
        }
        return { ...rule, when: { id: newId(), kind: 'all', children: [rule.when, node] } };
      });
    case 'group':
      return mapConditions(model, (candidate) => {
        if (candidate.id !== target.groupId || !isGroup(candidate)) return candidate;
        const children = [...candidate.children];
        const index = Math.max(0, Math.min(target.index, children.length));
        children.splice(index, 0, node);
        return { ...candidate, children };
      });
    case 'not':
      return mapConditions(model, (candidate) => {
        if (candidate.id !== target.notId || candidate.kind !== 'not') return candidate;
        if (candidate.child === null) return { ...candidate, child: node };
        if (isGroup(candidate.child)) {
          return {
            ...candidate,
            child: { ...candidate.child, children: [...candidate.child.children, node] },
          };
        }
        return {
          ...candidate,
          child: { id: newId(), kind: 'all', children: [candidate.child, node] },
        };
      });
  }
}

function targetContainerId(target: ConditionTarget): string {
  if (target.kind === 'group') return target.groupId;
  if (target.kind === 'not') return target.notId;
  return target.ruleBlockId;
}

/**
 * Moves a condition to a target. Refused (model unchanged) when the target lies inside the moved
 * node. Within the same group, the index refers to the list before the move.
 */
export function moveCondition(
  model: RulesModel,
  id: string,
  target: ConditionTarget,
  newId: IdFactory,
): RulesModel {
  const node = findCondition(model, id);
  if (!node) return model;
  if (target.kind !== 'root' && containsNode(node, targetContainerId(target))) return model;
  let adjusted = target;
  if (target.kind === 'group') {
    const group = findCondition(model, target.groupId);
    if (group && isGroup(group)) {
      const from = group.children.findIndex((child) => child.id === id);
      if (from !== -1 && from < target.index) adjusted = { ...target, index: target.index - 1 };
    }
  }
  return insertCondition(removeCondition(model, id), adjusted, node, newId);
}

export function updateLeafParams(
  model: RulesModel,
  id: string,
  params: Readonly<Record<string, unknown>>,
): RulesModel {
  return mapConditions(model, (node) =>
    node.id === id && node.kind === 'leaf' ? { ...node, params: compactParams(params) } : node,
  );
}

export function setGroupKind(model: RulesModel, id: string, kind: GroupKind): RulesModel {
  return mapConditions(model, (node) =>
    node.id === id && isGroup(node) && node.kind !== kind ? { ...node, kind } : node,
  );
}

/** Wraps a condition in "not" (excluded when it matches). */
export function wrapInNot(model: RulesModel, id: string, newId: IdFactory): RulesModel {
  return mapConditions(model, (node) =>
    node.id === id ? { id: newId(), kind: 'not', child: node } : node,
  );
}

/** Replaces a "not" with its condition. */
export function unwrapNot(model: RulesModel, id: string): RulesModel {
  return mapConditions(model, (node) => (node.id === id && node.kind === 'not' ? node.child : node));
}

// ----------------------------------------------------------------------------------- actions

function mapActions(model: RulesModel, ruleBlockId: string, update: (actions: ActionBlock[]) => void) {
  return mapRules(model, (rule) => {
    if (rule.id !== ruleBlockId) return rule;
    const then = [...rule.then];
    update(then);
    return { ...rule, then };
  });
}

export function insertAction(
  model: RulesModel,
  ruleBlockId: string,
  index: number,
  action: ActionBlock,
): RulesModel {
  return mapActions(model, ruleBlockId, (actions) => {
    actions.splice(Math.max(0, Math.min(index, actions.length)), 0, action);
  });
}

export function removeAction(model: RulesModel, actionId: string): RulesModel {
  return mapRules(model, (rule) =>
    rule.then.some((action) => action.id === actionId)
      ? { ...rule, then: rule.then.filter((action) => action.id !== actionId) }
      : rule,
  );
}

/** Moves an action within its rule or into another rule (index in the target list after removal). */
export function moveAction(
  model: RulesModel,
  actionId: string,
  ruleBlockId: string,
  index: number,
): RulesModel {
  const found = findAction(model, actionId);
  if (!found) return model;
  return insertAction(removeAction(model, actionId), ruleBlockId, index, found.action);
}

export function updateActionParams(
  model: RulesModel,
  actionId: string,
  params: Readonly<Record<string, unknown>>,
): RulesModel {
  return mapRules(model, (rule) =>
    rule.then.some((action) => action.id === actionId)
      ? {
          ...rule,
          then: rule.then.map((action) =>
            action.id === actionId ? { ...action, params: compactParams(params) } : action,
          ),
        }
      : rule,
  );
}

// ------------------------------------------------------------------------------------- rules

export type RulePatch = Partial<Pick<RuleBlock, 'name' | 'priority' | 'stopProcessing'>>;

export function updateRule(model: RulesModel, ruleBlockId: string, patch: RulePatch): RulesModel {
  return mapRules(model, (rule) => (rule.id === ruleBlockId ? { ...rule, ...patch } : rule));
}

export function addRule(model: RulesModel, rule: RuleBlock): RulesModel {
  return { rules: [...model.rules, rule] };
}

export function removeRule(model: RulesModel, ruleBlockId: string): RulesModel {
  const rules = model.rules.filter((rule) => rule.id !== ruleBlockId);
  return rules.length === model.rules.length ? model : { rules };
}

/**
 * Rules run by priority (highest first), so the canvas shows them in that order and reordering
 * rewrites the priorities top to bottom in steps of ten (keeping the existing values when they are
 * already strictly descending in the new order).
 */
export function moveRule(model: RulesModel, ruleBlockId: string, toIndex: number): RulesModel {
  const from = model.rules.findIndex((rule) => rule.id === ruleBlockId);
  if (from === -1) return model;
  const rules = [...model.rules];
  const [moved] = rules.splice(from, 1);
  if (!moved) return model;
  rules.splice(Math.max(0, Math.min(toIndex, rules.length)), 0, moved);
  const descending = rules.every(
    (rule, i) => i === 0 || (rules[i - 1]?.priority ?? Infinity) > rule.priority,
  );
  if (descending) return { rules };
  const count = rules.length;
  return { rules: rules.map((rule, i) => ({ ...rule, priority: (count - i) * 10 })) };
}

/** A DSL rule id that no rule of the model uses: `rule-1`, `rule-2`... */
export function nextRuleId(model: RulesModel, base = 'rule'): string {
  const taken = new Set(model.rules.map((rule) => rule.ruleId));
  let n = model.rules.length + 1;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

function cloneCondition(node: ConditionNode, newId: IdFactory): ConditionNode {
  if (isGroup(node)) {
    return { id: newId(), kind: node.kind, children: node.children.map((child) => cloneCondition(child, newId)) };
  }
  if (node.kind === 'not') {
    return { id: newId(), kind: 'not', child: node.child ? cloneCondition(node.child, newId) : null };
  }
  return { id: newId(), kind: 'leaf', type: node.type, params: { ...node.params } };
}

/**
 * A copy of a rule right below it, with fresh node ids, a new rule id and the given name; its
 * priority sits just under the original's so the copy runs next.
 */
export function duplicateRule(
  model: RulesModel,
  ruleBlockId: string,
  name: string,
  newId: IdFactory,
): { readonly model: RulesModel; readonly copyId: string | null } {
  const index = model.rules.findIndex((rule) => rule.id === ruleBlockId);
  const original = model.rules[index];
  if (!original) return { model, copyId: null };
  const copy: RuleBlock = {
    id: newId(),
    ruleId: nextRuleId(model, 'copy'),
    name,
    priority: original.priority - 1,
    stopProcessing: original.stopProcessing,
    when: original.when ? cloneCondition(original.when, newId) : null,
    then: original.then.map((action) => ({ id: newId(), type: action.type, params: { ...action.params } })),
  };
  const rules = [...model.rules];
  rules.splice(index + 1, 0, copy);
  return { model: { rules }, copyId: copy.id };
}

/** A new rule ranked below every existing one, with an empty "all" group to drop conditions in. */
export function newRule(model: RulesModel, name: string, newId: IdFactory): RuleBlock {
  const lowest = model.rules.reduce((min, rule) => Math.min(min, rule.priority), Infinity);
  return {
    id: newId(),
    ruleId: nextRuleId(model),
    name,
    priority: Number.isFinite(lowest) ? lowest - 10 : 10,
    stopProcessing: false,
    when: { id: newId(), kind: 'all', children: [] },
    then: [],
  };
}

/**
 * Rules sorted by priority, highest first (stable: equal priorities keep their order), so the
 * canvas reads top to bottom in evaluation order after a priority is typed in.
 */
export function sortByPriority(model: RulesModel): RulesModel {
  const rules = model.rules
    .map((rule, index) => ({ rule, index }))
    .sort((a, b) => b.rule.priority - a.rule.priority || a.index - b.index)
    .map(({ rule }) => rule);
  return rules.every((rule, i) => rule === model.rules[i]) ? model : { rules };
}

/** Drops parameters set to `undefined` (a cleared optional field), so the DSL never stores them. */
export function compactParams(
  params: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined));
}
