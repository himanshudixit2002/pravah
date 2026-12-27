import {
  isGroup,
  type ActionBlock,
  type ConditionNode,
  type IdFactory,
  type RuleBlock,
  type RulesModel,
} from './tree';

/**
 * Conversion between the stored rule DSL (version 1, `campaigns.rules`) and the builder model.
 *
 * `fromRuleSet` is tolerant: it reads whatever JSON the campaign holds and reports what it could not
 * understand instead of throwing, so a campaign saved by a newer server still opens. `toRuleSet`
 * writes exactly the DSL shape the rewards validator accepts. For every document the validator
 * accepts, `toRuleSet(fromRuleSet(doc).model)` equals `doc` (an explicit `stopProcessing: false` is
 * the one spelling that comes back omitted, which means the same).
 */
export const RULE_DSL_VERSION = 1;

export type DslCondition =
  | { readonly all: readonly DslCondition[] }
  | { readonly any: readonly DslCondition[] }
  | { readonly not: DslCondition }
  | DslNode;

export interface DslNode {
  readonly type: string;
  readonly [param: string]: unknown;
}

export interface DslRule {
  readonly id: string;
  readonly name: string;
  readonly priority: number;
  readonly when: DslCondition;
  readonly then: readonly DslNode[];
  readonly stopProcessing?: boolean;
}

export interface DslRuleSet {
  readonly v: typeof RULE_DSL_VERSION;
  readonly rules: readonly DslRule[];
}

export interface ParsedRuleSet {
  readonly model: RulesModel;
  /** JSON paths the builder could not read (they are dropped from the model). */
  readonly problems: readonly string[];
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function paramsOf(node: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return Object.fromEntries(Object.entries(node).filter(([key]) => key !== 'type'));
}

function readCondition(
  value: unknown,
  path: string,
  newId: IdFactory,
  problems: string[],
): ConditionNode | null {
  if (!isRecord(value)) {
    problems.push(path);
    return null;
  }
  for (const kind of ['all', 'any'] as const) {
    const list = value[kind];
    if (list !== undefined) {
      const children = Array.isArray(list)
        ? list
            .map((child: unknown, i) => readCondition(child, `${path}.${kind}[${i}]`, newId, problems))
            .filter((child): child is ConditionNode => child !== null)
        : [];
      if (!Array.isArray(list)) problems.push(`${path}.${kind}`);
      return { id: newId(), kind, children };
    }
  }
  if ('not' in value) {
    return {
      id: newId(),
      kind: 'not',
      child: readCondition(value.not, `${path}.not`, newId, problems),
    };
  }
  if (typeof value.type !== 'string') {
    problems.push(path);
    return null;
  }
  return { id: newId(), kind: 'leaf', type: value.type, params: paramsOf(value) };
}

function readAction(
  value: unknown,
  path: string,
  newId: IdFactory,
  problems: string[],
): ActionBlock | null {
  if (!isRecord(value) || typeof value.type !== 'string') {
    problems.push(path);
    return null;
  }
  return { id: newId(), type: value.type, params: paramsOf(value) };
}

function readRule(
  value: unknown,
  index: number,
  newId: IdFactory,
  problems: string[],
): RuleBlock | null {
  const path = `rules[${index}]`;
  if (!isRecord(value)) {
    problems.push(path);
    return null;
  }
  const then = Array.isArray(value.then) ? value.then : [];
  if (!Array.isArray(value.then)) problems.push(`${path}.then`);
  return {
    id: newId(),
    ruleId: typeof value.id === 'string' ? value.id : `rule-${index + 1}`,
    name: typeof value.name === 'string' ? value.name : '',
    priority: typeof value.priority === 'number' ? value.priority : 0,
    stopProcessing: value.stopProcessing === true,
    when:
      value.when === undefined
        ? null
        : readCondition(value.when, `${path}.when`, newId, problems),
    then: then
      .map((action: unknown, i) => readAction(action, `${path}.then[${i}]`, newId, problems))
      .filter((action): action is ActionBlock => action !== null),
  };
}

/** Reads a stored rule set (or anything else) into the builder model. */
export function fromRuleSet(value: unknown, newId: IdFactory): ParsedRuleSet {
  const problems: string[] = [];
  if (!isRecord(value)) {
    return { model: { rules: [] }, problems: value === null || value === undefined ? [] : [''] };
  }
  if (value.v !== RULE_DSL_VERSION) problems.push('v');
  const list = Array.isArray(value.rules) ? value.rules : [];
  if (!Array.isArray(value.rules)) problems.push('rules');
  const rules = list
    .map((rule: unknown, i) => readRule(rule, i, newId, problems))
    .filter((rule): rule is RuleBlock => rule !== null);
  return { model: { rules }, problems };
}

function writeCondition(node: ConditionNode): DslCondition {
  if (isGroup(node)) {
    const children = node.children.map(writeCondition);
    return node.kind === 'all' ? { all: children } : { any: children };
  }
  if (node.kind === 'not') {
    // an empty "not" cannot be expressed; validation blocks saving it, the draft keeps an empty group
    return { not: node.child ? writeCondition(node.child) : { all: [] } };
  }
  return { type: node.type, ...node.params };
}

function writeAction(action: ActionBlock): DslNode {
  return { type: action.type, ...action.params };
}

function writeRule(rule: RuleBlock): DslRule {
  return {
    id: rule.ruleId,
    name: rule.name,
    priority: rule.priority,
    when: rule.when ? writeCondition(rule.when) : { all: [] },
    then: rule.then.map(writeAction),
    ...(rule.stopProcessing ? { stopProcessing: true } : {}),
  };
}

/** Writes the model as the DSL document the campaign stores. */
export function toRuleSet(model: RulesModel): DslRuleSet {
  return { v: RULE_DSL_VERSION, rules: model.rules.map(writeRule) };
}
