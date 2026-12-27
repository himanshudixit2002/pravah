import { err, ok, type DomainError, type FeatureKey, type Result } from '@pravah/kernel';
import { RewardsErrors } from '../errors';
import { Params, validateParams } from './params';
import { type RuleRegistries } from './registry';
import {
  RULE_DSL_VERSION,
  isAllCondition,
  isAnyCondition,
  isNotCondition,
  type ActionNode,
  type Condition,
  type EvaluationStage,
  type LeafCondition,
  type Rule,
  type RuleSet,
} from './types';

export const RULE_LIMITS = {
  maxRules: 50,
  maxActionsPerRule: 10,
  maxGroupSize: 20,
  maxDepth: 6,
  maxLeavesPerRule: 40,
  minPriority: -1000,
  maxPriority: 1000,
  maxNameLength: 80,
} as const;

export const RULE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}$/;

export interface RuleIssue {
  readonly path: string;
  readonly message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The elements of an untrusted array (empty for anything else). */
function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value.map((v: unknown) => v) : [];
}

const GROUP_KEYS = ['all', 'any', 'not'] as const;
const RULE_KEYS = new Set(['id', 'name', 'priority', 'when', 'then', 'stopProcessing']);

class Validator {
  readonly issues: RuleIssue[] = [];
  private leaves = 0;

  constructor(private readonly registries: RuleRegistries) {}

  add(path: string, message: string): void {
    this.issues.push({ path, message });
  }

  condition(node: unknown, path: string, depth: number): void {
    if (!isRecord(node)) return this.add(path, 'must be a condition object');
    if (depth > RULE_LIMITS.maxDepth) return this.add(path, `nests deeper than ${RULE_LIMITS.maxDepth}`);
    const groupKeys = GROUP_KEYS.filter((k) => k in node);
    if (groupKeys.length > 0) {
      if (groupKeys.length > 1 || Object.keys(node).length > 1) {
        return this.add(path, 'a group has exactly one of all, any or not');
      }
      const key = groupKeys[0] ?? 'all';
      if (key === 'not') return this.condition(node.not, `${path}.not`, depth + 1);
      const children = list(node[key]);
      if (!Array.isArray(node[key]) || children.length === 0 || children.length > RULE_LIMITS.maxGroupSize) {
        return this.add(`${path}.${key}`, `must list 1-${RULE_LIMITS.maxGroupSize} conditions`);
      }
      children.forEach((child, i) => this.condition(child, `${path}.${key}[${i}]`, depth + 1));
      return;
    }
    this.leaves += 1;
    this.leaf(node, path);
  }

  private leaf(node: Record<string, unknown>, path: string): void {
    const type = node.type;
    if (typeof type !== 'string') return this.add(path, 'needs a condition type');
    const strategy = this.registries.conditions.get(type);
    if (!strategy) return this.add(`${path}.type`, `unknown condition type ${type}`);
    const problems = validateParams(strategy.params, node);
    problems.forEach((i) => this.add(`${path}.${i.param}`, i.message));
    if (problems.length === 0) {
      (strategy.refine?.(new Params(node)) ?? []).forEach((m) => this.add(path, m));
    }
  }

  action(node: unknown, path: string): void {
    if (!isRecord(node)) return this.add(path, 'must be an action object');
    const type = node.type;
    if (typeof type !== 'string') return this.add(path, 'needs an action type');
    const strategy = this.registries.actions.get(type);
    if (!strategy) return this.add(`${path}.type`, `unknown action type ${type}`);
    const problems = validateParams(strategy.params, node);
    problems.forEach((i) => this.add(`${path}.${i.param}`, i.message));
    if (problems.length === 0) {
      (strategy.refine?.(new Params(node)) ?? []).forEach((m) => this.add(path, m));
    }
  }

  rule(node: unknown, path: string, seen: Set<string>): void {
    if (!isRecord(node)) return this.add(path, 'must be a rule object');
    for (const key of Object.keys(node)) if (!RULE_KEYS.has(key)) this.add(`${path}.${key}`, 'is not a rule field');
    const id = node.id;
    if (typeof id !== 'string' || !RULE_ID_PATTERN.test(id)) {
      this.add(`${path}.id`, 'must be 1-40 lowercase letters, digits, - or _');
    } else if (seen.has(id)) {
      this.add(`${path}.id`, `duplicate rule id ${id}`);
    } else {
      seen.add(id);
    }
    const name = node.name;
    if (typeof name !== 'string' || name.trim().length === 0 || name.length > RULE_LIMITS.maxNameLength) {
      this.add(`${path}.name`, `must be 1-${RULE_LIMITS.maxNameLength} characters`);
    }
    const priority = node.priority;
    if (
      !Number.isInteger(priority) ||
      (priority as number) < RULE_LIMITS.minPriority ||
      (priority as number) > RULE_LIMITS.maxPriority
    ) {
      this.add(`${path}.priority`, `must be an integer from ${RULE_LIMITS.minPriority} to ${RULE_LIMITS.maxPriority}`);
    }
    if (node.stopProcessing !== undefined && typeof node.stopProcessing !== 'boolean') {
      this.add(`${path}.stopProcessing`, 'must be true or false');
    }
    this.leaves = 0;
    this.condition(node.when, `${path}.when`, 1);
    if (this.leaves > RULE_LIMITS.maxLeavesPerRule) {
      this.add(`${path}.when`, `has more than ${RULE_LIMITS.maxLeavesPerRule} conditions`);
    }
    const then = list(node.then);
    if (!Array.isArray(node.then) || then.length === 0 || then.length > RULE_LIMITS.maxActionsPerRule) {
      this.add(`${path}.then`, `must list 1-${RULE_LIMITS.maxActionsPerRule} actions`);
      return;
    }
    then.forEach((a, i) => this.action(a, `${path}.then[${i}]`));
  }
}

/**
 * Checks untrusted JSON as a rule set against the registries: structure, limits, unique rule ids, known
 * types and every parameter (spec + strategy refinement). Issues carry JSON paths for the builder. An
 * empty rule set is valid (drafts); activation separately requires at least one rule.
 */
export function checkRuleSet(
  input: unknown,
  registries: RuleRegistries,
): { readonly issues: readonly RuleIssue[]; readonly ruleSet: RuleSet | null } {
  const v = new Validator(registries);
  if (!isRecord(input)) {
    v.add('', 'must be an object { v: 1, rules: [...] }');
    return { issues: v.issues, ruleSet: null };
  }
  for (const key of Object.keys(input)) if (key !== 'v' && key !== 'rules') v.add(key, 'is not a field');
  if (input.v !== RULE_DSL_VERSION) v.add('v', `must be ${RULE_DSL_VERSION}`);
  const rules = list(input.rules);
  if (!Array.isArray(input.rules) || rules.length > RULE_LIMITS.maxRules) {
    v.add('rules', `must list at most ${RULE_LIMITS.maxRules} rules`);
  } else {
    const seen = new Set<string>();
    rules.forEach((r, i) => v.rule(r, `rules[${i}]`, seen));
  }
  if (v.issues.length > 0) return { issues: v.issues, ruleSet: null };
  return { issues: [], ruleSet: { v: RULE_DSL_VERSION, rules: rules.filter(isRecord).map(toRule) } };
}

/** `checkRuleSet` as a Result: `RULES_INVALID` with `{ issues }` details. */
export function validateRuleSet(input: unknown, registries: RuleRegistries): Result<RuleSet, DomainError> {
  const checked = checkRuleSet(input, registries);
  return checked.ruleSet === null
    ? err(RewardsErrors.RulesInvalid({ issues: checked.issues }))
    : ok(checked.ruleSet);
}

// Rebuilders: run only after the validator accepted the input, so they read fields without checks
// beyond what TypeScript needs to type the result.
function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function toCondition(node: Record<string, unknown>): Condition {
  if ('all' in node) return { all: list(node.all).filter(isRecord).map(toCondition) };
  if ('any' in node) return { any: list(node.any).filter(isRecord).map(toCondition) };
  if ('not' in node && isRecord(node.not)) return { not: toCondition(node.not) };
  return { ...node, type: str(node.type) };
}

function toAction(node: Record<string, unknown>): ActionNode {
  return { ...node, type: str(node.type) };
}

function toRule(node: Record<string, unknown>): Rule {
  return {
    id: str(node.id),
    name: str(node.name),
    priority: typeof node.priority === 'number' ? node.priority : 0,
    when: isRecord(node.when) ? toCondition(node.when) : { all: [] },
    then: list(node.then).filter(isRecord).map(toAction),
    ...(typeof node.stopProcessing === 'boolean' ? { stopProcessing: node.stopProcessing } : {}),
  };
}

function collectLeaves(condition: Condition, out: LeafCondition[]): void {
  if (isAllCondition(condition)) condition.all.forEach((c) => collectLeaves(c, out));
  else if (isAnyCondition(condition)) condition.any.forEach((c) => collectLeaves(c, out));
  else if (isNotCondition(condition)) collectLeaves(condition.not, out);
  else out.push(condition);
}

export function leavesOf(rule: Rule): readonly LeafCondition[] {
  const out: LeafCondition[] = [];
  collectLeaves(rule.when, out);
  return out;
}

export function actionsOf(ruleSet: RuleSet): readonly ActionNode[] {
  return ruleSet.rules.flatMap((r) => r.then);
}

/** Every plan feature the rule set's actions need, sorted and distinct. */
export function requiredFeatures(ruleSet: RuleSet, registries: RuleRegistries): readonly FeatureKey[] {
  const features = new Set<FeatureKey>();
  for (const action of actionsOf(ruleSet)) {
    const strategy = registries.actions.get(action.type);
    if (strategy) strategy.features(new Params(action)).forEach((f) => features.add(f));
  }
  return [...features].sort();
}

/** The stages the rule set has actions for (a coupon campaign needs a checkout action). */
export function stagesOf(ruleSet: RuleSet, registries: RuleRegistries): readonly EvaluationStage[] {
  const stages = new Set<EvaluationStage>();
  for (const action of actionsOf(ruleSet)) {
    const strategy = registries.actions.get(action.type);
    if (strategy) stages.add(strategy.stage);
  }
  return [...stages].sort();
}
