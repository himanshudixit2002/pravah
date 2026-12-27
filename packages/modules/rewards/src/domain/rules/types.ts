import { type Money } from '@pravah/kernel';

/**
 * The rule DSL (version 1). Rules are data stored in `campaigns.rules`:
 *
 *   { "v": 1, "rules": [ { "id": "silver", "name": "Silver", "priority": 20,
 *       "when": { "all": [ { "type": "invoice_total", "gte": "200000", "lt": "500000" } ] },
 *       "then": [ { "type": "issue_voucher", "value": "20000", "tierKey": "silver", "validDays": 30 } ],
 *       "stopProcessing": true } ] }
 *
 * Money is minor units in an integer string (ADR-0007); the campaign currency applies. Leaf conditions
 * and actions are `{ type, ...params }` nodes interpreted by registered strategies (open/closed).
 */
export const RULE_DSL_VERSION = 1;

export interface RuleSet {
  readonly v: typeof RULE_DSL_VERSION;
  readonly rules: readonly Rule[];
}

export interface Rule {
  /** Stable within the campaign; traces and grants reference it. */
  readonly id: string;
  readonly name: string;
  /** Higher runs first; ties break on `id`, so input order never matters. */
  readonly priority: number;
  readonly when: Condition;
  readonly then: readonly ActionNode[];
  /** When this rule matches, lower-priority rules are not evaluated (tiers). */
  readonly stopProcessing?: boolean | undefined;
}

export type Condition = AllCondition | AnyCondition | NotCondition | LeafCondition;

export interface AllCondition {
  readonly all: readonly Condition[];
}

export interface AnyCondition {
  readonly any: readonly Condition[];
}

export interface NotCondition {
  readonly not: Condition;
}

/** `{ type, ...params }`; params are validated by the strategy's `ParamSpec`. */
export interface LeafCondition {
  readonly type: string;
  readonly [param: string]: unknown;
}

export interface ActionNode {
  readonly type: string;
  readonly [param: string]: unknown;
}

export function isAllCondition(c: Condition): c is AllCondition {
  return 'all' in c;
}

export function isAnyCondition(c: Condition): c is AnyCondition {
  return 'any' in c;
}

export function isNotCondition(c: Condition): c is NotCondition {
  return 'not' in c;
}

// ---------------------------------------------------------------------------------------------
// Facts and context
// ---------------------------------------------------------------------------------------------

/** One line of the purchase. Quantities are scaled by 1000 (kernel `Quantity`). */
export interface LineFact {
  readonly productId: string | null;
  readonly variantId: string | null;
  readonly categoryId: string | null;
  readonly quantityScaled: bigint;
  /** What the line costs as billed (cart: as priced); the base of discounts and spend facts. */
  readonly total: Money;
}

export interface PurchaseFacts {
  readonly total: Money;
  readonly lines: readonly LineFact[];
  readonly paymentMethods: readonly string[];
  readonly branchId: string | null;
  /** Invoice issue time, cart time or the claimed invoice date (local midnight). */
  readonly occurredAt: Date;
}

/** What the rules know about the customer, relative to this purchase (never including it). */
export interface CustomerRuleFacts {
  readonly customerId: string;
  readonly segmentIds: readonly string[];
  readonly segmentKeys: readonly string[];
  /** Purchases before this one (issued, not voided). */
  readonly priorVisitCount: number;
  readonly priorSpend: Money;
  /** The latest purchase before this one. */
  readonly lastPurchaseAt: Date | null;
  /** `YYYY-MM-DD` (year ignored) or null. */
  readonly birthday: string | null;
}

export const SOURCE_KINDS = ['invoice', 'claim', 'cart', 'referral', 'manual'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const REFERRAL_ROLES = ['referrer', 'referred'] as const;
export type ReferralRole = (typeof REFERRAL_ROLES)[number];

export interface SourceFacts {
  readonly kind: SourceKind;
  readonly referralRole: ReferralRole | null;
}

export interface Facts {
  readonly source: SourceFacts;
  readonly purchase: PurchaseFacts;
  readonly customer: CustomerRuleFacts | null;
}

/** Checkout actions (discounts) apply to a cart; post-purchase actions to an issued invoice or claim. */
export const EVALUATION_STAGES = ['checkout', 'post_purchase'] as const;
export type EvaluationStage = (typeof EVALUATION_STAGES)[number];

export interface EvaluationContext {
  /** The clock timestamp of the evaluation (part of the deterministic input). */
  readonly now: Date;
  readonly timezone: string;
  readonly currency: string;
  readonly stage: EvaluationStage;
}

// ---------------------------------------------------------------------------------------------
// Descriptions, rewards and traces
// ---------------------------------------------------------------------------------------------

export type DescriptionParam = string | number | boolean | null | readonly string[];

/** Structured, translatable explanation; `text` is the English fallback. */
export interface Description {
  readonly key: string;
  readonly params: Readonly<Record<string, DescriptionParam>>;
  readonly text: string;
}

export function describe(
  key: string,
  text: string,
  params: Readonly<Record<string, DescriptionParam>> = {},
): Description {
  return { key, params, text };
}

export const INSTANT_WIN_GAMES = ['scratch_card', 'spin_wheel'] as const;
export type InstantWinGame = (typeof INSTANT_WIN_GAMES)[number];

/** What one action grants. Discount-family rewards carry the computed amount. */
export type RewardItem =
  | {
      readonly kind: 'discount';
      readonly amount: Money;
      readonly rewardType: 'discount' | 'free_item';
    }
  | { readonly kind: 'free_delivery' }
  | {
      readonly kind: 'voucher';
      readonly value: Money | null;
      readonly giftId: string | null;
      readonly tierKey: string | null;
      readonly validDays: number;
      readonly codePrefix: string | null;
      readonly codeLength: number | null;
    }
  | { readonly kind: 'draw_entries'; readonly entries: number; readonly drawId: string | null }
  | { readonly kind: 'points'; readonly points: number }
  | { readonly kind: 'points_multiplier'; readonly basisPoints: number }
  | { readonly kind: 'instant_win_play'; readonly game: InstantWinGame; readonly plays: number }
  | { readonly kind: 'tier_upgrade'; readonly tierKey: string };

/** A reward with the rule and action that produced it. */
export interface RewardGrant {
  readonly ruleId: string;
  readonly actionType: string;
  readonly reward: RewardItem;
}

export interface ConditionTrace {
  readonly node: 'all' | 'any' | 'not' | 'leaf';
  readonly type: string | null;
  readonly passed: boolean;
  readonly reason: Description;
  readonly children: readonly ConditionTrace[];
}

export interface ActionTrace {
  readonly type: string;
  readonly applied: boolean;
  readonly reason: Description;
  readonly rewardCount: number;
}

export interface RuleTrace {
  readonly ruleId: string;
  readonly name: string;
  readonly priority: number;
  /** False when an earlier rule stopped processing. */
  readonly evaluated: boolean;
  readonly matched: boolean;
  readonly condition: ConditionTrace | null;
  readonly actions: readonly ActionTrace[];
  readonly note: Description | null;
}

/** "Why did I get this?": every rule, every condition outcome and every action, in evaluation order. */
export interface EvaluationTrace {
  readonly dslVersion: typeof RULE_DSL_VERSION;
  readonly stage: EvaluationStage;
  readonly evaluatedAt: string;
  readonly timezone: string;
  readonly rules: readonly RuleTrace[];
  readonly matchedRuleIds: readonly string[];
}

export interface EvaluationResult {
  readonly rewards: readonly RewardGrant[];
  readonly trace: EvaluationTrace;
}
