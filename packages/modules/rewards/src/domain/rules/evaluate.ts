import { defaultRegistries } from './defaults';
import { Params } from './params';
import { type RuleRegistries } from './registry';
import {
  RULE_DSL_VERSION,
  describe,
  isAllCondition,
  isAnyCondition,
  isNotCondition,
  type ActionTrace,
  type Condition,
  type ConditionTrace,
  type EvaluationContext,
  type EvaluationResult,
  type Facts,
  type RewardGrant,
  type Rule,
  type RuleSet,
  type RuleTrace,
} from './types';

/** Priority descending, then id ascending: the order is a function of the rules, never of the input. */
export function compareRules(a: Rule, b: Rule): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Evaluates every child (no short-circuit), so the trace explains each condition even when an earlier
 * one already decided the outcome.
 */
export function evaluateCondition(
  condition: Condition,
  facts: Facts,
  context: EvaluationContext,
  registries: RuleRegistries,
): ConditionTrace {
  if (isAllCondition(condition) || isAnyCondition(condition)) {
    const all = isAllCondition(condition);
    const children = (all ? condition.all : condition.any).map((c) =>
      evaluateCondition(c, facts, context, registries),
    );
    const passed = all
      ? children.length > 0 && children.every((c) => c.passed)
      : children.some((c) => c.passed);
    return {
      node: all ? 'all' : 'any',
      type: null,
      passed,
      reason: describe(
        `group.${all ? 'all' : 'any'}.${passed ? 'passed' : 'failed'}`,
        all
          ? passed
            ? 'Every condition is met'
            : 'Not every condition is met'
          : passed
            ? 'At least one condition is met'
            : 'None of the conditions is met',
      ),
      children,
    };
  }
  if (isNotCondition(condition)) {
    const child = evaluateCondition(condition.not, facts, context, registries);
    return {
      node: 'not',
      type: null,
      passed: !child.passed,
      reason: describe(
        `group.not.${child.passed ? 'failed' : 'passed'}`,
        child.passed ? 'The excluded condition is met' : 'The excluded condition is not met',
      ),
      children: [child],
    };
  }
  const strategy = registries.conditions.get(condition.type);
  if (!strategy) {
    return {
      node: 'leaf',
      type: condition.type,
      passed: false,
      reason: describe('condition.unknown', `Unknown condition ${condition.type}`, {
        type: condition.type,
      }),
      children: [],
    };
  }
  const outcome = strategy.evaluate(new Params(condition), facts, context);
  return { node: 'leaf', type: condition.type, passed: outcome.passed, reason: outcome.reason, children: [] };
}

function runActions(
  rule: Rule,
  facts: Facts,
  context: EvaluationContext,
  registries: RuleRegistries,
  rewards: RewardGrant[],
): readonly ActionTrace[] {
  return rule.then.map((action): ActionTrace => {
    const strategy = registries.actions.get(action.type);
    if (!strategy) {
      return {
        type: action.type,
        applied: false,
        reason: describe('action.unknown', `Unknown action ${action.type}`),
        rewardCount: 0,
      };
    }
    if (strategy.stage !== context.stage) {
      return {
        type: action.type,
        applied: false,
        reason: describe(
          `action.stage.${strategy.stage}`,
          strategy.stage === 'checkout' ? 'Applies at checkout' : 'Applies after the purchase',
          { stage: strategy.stage },
        ),
        rewardCount: 0,
      };
    }
    const outcome = strategy.apply(new Params(action), facts, context);
    for (const reward of outcome.rewards) {
      rewards.push({ ruleId: rule.id, actionType: action.type, reward });
    }
    return {
      type: action.type,
      applied: outcome.rewards.length > 0,
      reason: outcome.reason,
      rewardCount: outcome.rewards.length,
    };
  });
}

/**
 * The rule engine: a pure, deterministic function of the rules, the facts and the context (which carries
 * the clock timestamp). Rules run by priority; a matching rule with `stopProcessing` ends evaluation
 * (tiers). Returns the rewards plus a trace of every rule, condition and action, so "why did I get
 * this?" always has an answer.
 */
export function evaluate(
  rules: RuleSet,
  facts: Facts,
  context: EvaluationContext,
  registries: RuleRegistries = defaultRegistries(),
): EvaluationResult {
  const rewards: RewardGrant[] = [];
  const traces: RuleTrace[] = [];
  let stoppedBy: string | null = null;
  for (const rule of [...rules.rules].sort(compareRules)) {
    if (stoppedBy !== null) {
      traces.push({
        ruleId: rule.id,
        name: rule.name,
        priority: rule.priority,
        evaluated: false,
        matched: false,
        condition: null,
        actions: [],
        note: describe('rule.not_evaluated', `Rule ${stoppedBy} already applied`, { stoppedBy }),
      });
      continue;
    }
    const condition = evaluateCondition(rule.when, facts, context, registries);
    const actions = condition.passed ? runActions(rule, facts, context, registries, rewards) : [];
    const stops = condition.passed && rule.stopProcessing === true;
    if (stops) stoppedBy = rule.id;
    traces.push({
      ruleId: rule.id,
      name: rule.name,
      priority: rule.priority,
      evaluated: true,
      matched: condition.passed,
      condition,
      actions,
      note: stops ? describe('rule.stops_further', 'Lower-priority rules are skipped') : null,
    });
  }
  return {
    rewards,
    trace: {
      dslVersion: RULE_DSL_VERSION,
      stage: context.stage,
      evaluatedAt: context.now.toISOString(),
      timezone: context.timezone,
      rules: traces,
      matchedRuleIds: traces.filter((t) => t.matched).map((t) => t.ruleId),
    },
  };
}
