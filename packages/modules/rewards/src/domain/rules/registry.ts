import { type FeatureKey } from '@pravah/kernel';
import { type ParamSpec, type Params } from './params';
import {
  type Description,
  type EvaluationContext,
  type EvaluationStage,
  type Facts,
  type RewardItem,
} from './types';

export interface ConditionOutcome {
  readonly passed: boolean;
  readonly reason: Description;
}

/**
 * A condition type (Specification pattern). Pure: the same params, facts and context always give the
 * same outcome. A new condition is a new strategy registered under a new type; nothing else changes.
 */
export interface ConditionStrategy {
  readonly params: ParamSpec;
  /** Cross-field checks after the spec passed (e.g. "at least one bound"). */
  refine?(params: Params): readonly string[];
  evaluate(params: Params, facts: Facts, context: EvaluationContext): ConditionOutcome;
  describe(params: Params): Description;
}

export interface ActionOutcome {
  readonly rewards: readonly RewardItem[];
  readonly reason: Description;
}

/** A reward action type. `stage` says whether it applies to a cart (discounts) or after a purchase. */
export interface ActionStrategy {
  readonly params: ParamSpec;
  readonly stage: EvaluationStage;
  /** Plan features a campaign using this action needs (checked on create, update and activate). */
  features(params: Params): readonly FeatureKey[];
  refine?(params: Params): readonly string[];
  apply(params: Params, facts: Facts, context: EvaluationContext): ActionOutcome;
  describe(params: Params): Description;
}

const TYPE_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;

class StrategyRegistry<S> {
  private readonly strategies = new Map<string, S>();

  constructor(private readonly what: string) {}

  /** Registers a strategy; re-registering a type is a programming error. */
  register(type: string, strategy: S): this {
    if (!TYPE_PATTERN.test(type)) throw new Error(`Invalid ${this.what} type: ${type}`);
    if (this.strategies.has(type)) throw new Error(`Duplicate ${this.what} type: ${type}`);
    this.strategies.set(type, strategy);
    return this;
  }

  get(type: string): S | undefined {
    return this.strategies.get(type);
  }

  has(type: string): boolean {
    return this.strategies.has(type);
  }

  types(): readonly string[] {
    return [...this.strategies.keys()].sort();
  }

  entries(): readonly (readonly [string, S])[] {
    return [...this.strategies.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  }
}

/** Condition strategies by type. */
export class ConditionRegistry extends StrategyRegistry<ConditionStrategy> {
  constructor() {
    super('condition');
  }
}

/** Action strategies by type. */
export class ActionRegistry extends StrategyRegistry<ActionStrategy> {
  constructor() {
    super('action');
  }
}

export interface RuleRegistries {
  readonly conditions: ConditionRegistry;
  readonly actions: ActionRegistry;
}
