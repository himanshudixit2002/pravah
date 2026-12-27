import { type FeatureKey } from '@pravah/kernel';

/**
 * What the campaign builder knows about the rule DSL (version 1): every condition and action type
 * with the declarative parameter spec its strategy registered in `@pravah/rewards`. The server reads
 * the registries and hands this catalog to the builder, so a newly registered strategy appears in
 * the palette and gets a generated properties form without any builder change (open/closed). The
 * shapes mirror the rewards domain's `ParamSpec` exactly.
 */
export type ParamKind =
  | { readonly kind: 'money' }
  | { readonly kind: 'int'; readonly min: number; readonly max: number }
  | { readonly kind: 'quantity' }
  | { readonly kind: 'uuid' }
  | { readonly kind: 'uuids'; readonly min: number; readonly max: number }
  | { readonly kind: 'enum'; readonly values: readonly string[] }
  | {
      readonly kind: 'enums';
      readonly values: readonly string[];
      readonly min: number;
      readonly max: number;
    }
  | {
      readonly kind: 'ints';
      readonly min: number;
      readonly max: number;
      readonly minItems: number;
      readonly maxItems: number;
    }
  | { readonly kind: 'time' }
  | { readonly kind: 'date' }
  | {
      readonly kind: 'text';
      readonly pattern: string | null;
      readonly minLength: number;
      readonly maxLength: number;
    }
  | { readonly kind: 'bool' };

export type ParamDefinition = ParamKind & { readonly optional?: boolean | undefined };

export type ParamSpec = Readonly<Record<string, ParamDefinition>>;

export const EVALUATION_STAGES = ['checkout', 'post_purchase'] as const;
export type EvaluationStage = (typeof EVALUATION_STAGES)[number];

export interface ConditionEntry {
  readonly type: string;
  readonly params: ParamSpec;
}

export interface ActionEntry {
  readonly type: string;
  readonly params: ParamSpec;
  /** Checkout actions are discounts applied with a code; post-purchase ones reward after the bill. */
  readonly stage: EvaluationStage;
  /** Plan features the action needs with its parameters unset (the server reports the exact set). */
  readonly features: readonly FeatureKey[];
}

/** The DSL's structural limits (`RULE_LIMITS` in the rewards domain). */
export interface RuleLimits {
  readonly maxRules: number;
  readonly maxActionsPerRule: number;
  readonly maxGroupSize: number;
  readonly maxDepth: number;
  readonly maxLeavesPerRule: number;
  readonly minPriority: number;
  readonly maxPriority: number;
  readonly maxNameLength: number;
}

export interface BuilderCatalog {
  readonly dslVersion: number;
  readonly conditions: readonly ConditionEntry[];
  readonly actions: readonly ActionEntry[];
  readonly limits: RuleLimits;
}

export const RULE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/** Largest amount a rule may name: ₹1,00,00,00,000 in paise (the domain's `MAX_RULE_MONEY_MINOR`). */
export const MAX_RULE_MONEY_MINOR = 100_000_000_000n;

export function findCondition(catalog: BuilderCatalog, type: string): ConditionEntry | undefined {
  return catalog.conditions.find((entry) => entry.type === type);
}

export function findAction(catalog: BuilderCatalog, type: string): ActionEntry | undefined {
  return catalog.actions.find((entry) => entry.type === type);
}

/** The bounds of a range condition (`invoice_total`, `visit_count`...), in display order. */
export const RANGE_BOUNDS = ['gte', 'gt', 'lte', 'lt'] as const;
export type RangeBound = (typeof RANGE_BOUNDS)[number];

/**
 * A spec with the four optional range bounds of one kind is edited as one "between" field rather
 * than four unrelated inputs. Returns that kind, or null for a spec without a range.
 */
export function rangeKindOf(spec: ParamSpec): 'money' | 'int' | null {
  const kinds = RANGE_BOUNDS.map((bound) => spec[bound]?.kind);
  if (kinds.every((kind) => kind === 'money')) return 'money';
  if (kinds.every((kind) => kind === 'int')) return 'int';
  return null;
}

/** The parameters a form shows one by one: every parameter except the range bounds of a range spec. */
export function plainParams(spec: ParamSpec): readonly (readonly [string, ParamDefinition])[] {
  const ranged = rangeKindOf(spec) !== null;
  return Object.entries(spec).filter(
    ([name]) => !ranged || !(RANGE_BOUNDS as readonly string[]).includes(name),
  );
}

/**
 * The value a newly dropped node starts with for a required parameter: a choice list starts on its
 * first option and a switch off; anything the business must decide (amounts, products, days) stays
 * unset so validation asks for it instead of the builder guessing.
 */
export function defaultParamValue(definition: ParamDefinition): unknown {
  if (definition.kind === 'enum') return definition.values[0];
  if (definition.kind === 'bool') return false;
  return undefined;
}

/** Initial parameters for a new node: required ones get a starting value where one is obvious. */
export function initialParams(spec: ParamSpec): Readonly<Record<string, unknown>> {
  const params: Record<string, unknown> = {};
  for (const [name, definition] of Object.entries(spec)) {
    if (definition.optional) continue;
    const value = defaultParamValue(definition);
    if (value !== undefined) params[name] = value;
  }
  return params;
}
