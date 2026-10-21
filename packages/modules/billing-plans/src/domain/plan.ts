import {
  Currency,
  FEATURE_KEYS,
  LIMIT_KEYS,
  Money,
  err,
  ok,
  type DomainError,
  type FeatureKey,
  type LimitKey,
  type Result,
} from '@pravah/kernel';
import { type BillingCycle } from './billing-cycle';
import { BillingErrors } from './errors';

/** Plan codes are data (`plans.code`), so they are plain strings validated by `PLAN_CODE_PATTERN`. */
export type PlanCode = string;
export const PLAN_CODE_PATTERN = /^[a-z][a-z0-9_]{1,31}$/;

/** `null` means unlimited; a missing key means the plan does not limit it (also unlimited). */
export type PlanLimits = Readonly<Partial<Record<LimitKey, number | null>>>;

/**
 * A plan is data: a price per cycle, a set of feature flags and numeric limits. Editing a plan needs no
 * deploy; the platform admin changes rows and every organization on it picks the change up within the
 * entitlement cache TTL.
 */
export interface Plan {
  readonly code: PlanCode;
  readonly name: string;
  readonly description: string | null;
  readonly priceMonth: Money;
  readonly priceYear: Money;
  readonly trialDays: number;
  readonly features: readonly FeatureKey[];
  readonly limits: PlanLimits;
  readonly isPublic: boolean;
  readonly sortOrder: number;
  readonly version: number;
}

export function planPrice(plan: Plan, cycle: BillingCycle): Money {
  return cycle === 'year' ? plan.priceYear : plan.priceMonth;
}

export function isFreePlan(plan: Plan): boolean {
  return plan.priceMonth.isZero() && plan.priceYear.isZero();
}

export function planHasFeature(plan: Plan, feature: FeatureKey): boolean {
  return plan.features.includes(feature);
}

/** The configured maximum for a limit, `null` when unlimited (including when the plan never set it). */
export function planLimit(plan: Plan, limit: LimitKey): number | null {
  return plan.limits[limit] ?? null;
}

/** What an upgrade prompt wants unlocked: a feature, or enough headroom on a limit. */
export type EntitlementTarget =
  | { readonly kind: 'feature'; readonly feature: FeatureKey }
  | { readonly kind: 'limit'; readonly limit: LimitKey; readonly needed: number };

export function planUnlocks(plan: Plan, target: EntitlementTarget): boolean {
  if (target.kind === 'feature') return planHasFeature(plan, target.feature);
  const max = planLimit(plan, target.limit);
  return max === null || max >= target.needed;
}

/** Price ordering for one cycle, then sort order, so "cheapest plan that unlocks X" is deterministic. */
export function comparePlans(a: Plan, b: Plan, cycle: BillingCycle = 'month'): -1 | 0 | 1 {
  const byPrice = planPrice(a, cycle).compare(planPrice(b, cycle));
  if (byPrice !== 0) return byPrice;
  if (a.sortOrder !== b.sortOrder) return a.sortOrder < b.sortOrder ? -1 : 1;
  return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
}

/** The cheapest public plan that unlocks the target and costs more than `above` (when given). */
export function cheapestPlanUnlocking(
  plans: readonly Plan[],
  target: EntitlementTarget,
  options: { readonly cycle?: BillingCycle; readonly above?: Plan | null } = {},
): Plan | null {
  const cycle = options.cycle ?? 'month';
  const above = options.above ?? null;
  const candidates = plans
    .filter((plan) => plan.isPublic && planUnlocks(plan, target))
    .filter((plan) => above === null || comparePlans(plan, above, cycle) > 0)
    .sort((a, b) => comparePlans(a, b, cycle));
  return candidates[0] ?? null;
}

const MAX_TRIAL_DAYS = 365;

/** Structural validation shared by AdminUpdatePlan and the in-memory seed. */
export function validatePlan(plan: Plan): Result<Plan, DomainError> {
  const issues: string[] = [];
  if (!PLAN_CODE_PATTERN.test(plan.code)) issues.push('code: lowercase identifier of 2-32 chars');
  if (plan.name.trim().length < 2 || plan.name.length > 80) issues.push('name: 2-80 characters');
  if (plan.priceMonth.isNegative() || plan.priceYear.isNegative()) issues.push('price: negative');
  if (!plan.priceMonth.currency.equals(plan.priceYear.currency))
    issues.push('price: month and year currencies differ');
  if (!Number.isInteger(plan.trialDays) || plan.trialDays < 0 || plan.trialDays > MAX_TRIAL_DAYS)
    issues.push(`trialDays: integer 0-${MAX_TRIAL_DAYS}`);
  if (!Number.isInteger(plan.sortOrder)) issues.push('sortOrder: integer');
  if (!Number.isInteger(plan.version) || plan.version < 1) issues.push('version: positive integer');
  for (const feature of plan.features) {
    if (!(FEATURE_KEYS as readonly string[]).includes(feature))
      issues.push(`features: unknown key ${feature}`);
  }
  if (new Set(plan.features).size !== plan.features.length) issues.push('features: duplicates');
  for (const [key, value] of Object.entries(plan.limits)) {
    if (!(LIMIT_KEYS as readonly string[]).includes(key)) issues.push(`limits: unknown key ${key}`);
    if (value !== null && (!Number.isInteger(value) || value < 0))
      issues.push(`limits.${key}: non-negative integer or null`);
  }
  return issues.length === 0 ? ok(plan) : err(BillingErrors.InvalidPlan({ issues }));
}

export interface PlanInput {
  readonly code: PlanCode;
  readonly name: string;
  readonly description?: string | null;
  readonly priceMonthMinor: bigint | number;
  readonly priceYearMinor: bigint | number;
  readonly currency?: string;
  readonly trialDays?: number;
  readonly features: readonly FeatureKey[];
  readonly limits: PlanLimits;
  readonly isPublic?: boolean;
  readonly sortOrder?: number;
  readonly version?: number;
}

/** Builds and validates a plan from primitives (seed data, admin input, database rows). */
export function createPlan(input: PlanInput): Result<Plan, DomainError> {
  if (!Currency.isKnown(input.currency ?? 'INR'))
    return err(BillingErrors.InvalidPlan({ issues: ['currency: unknown'] }));
  const currency = input.currency ?? 'INR';
  return validatePlan({
    code: input.code,
    name: input.name,
    description: input.description ?? null,
    priceMonth: Money.of(input.priceMonthMinor, currency),
    priceYear: Money.of(input.priceYearMinor, currency),
    trialDays: input.trialDays ?? 0,
    features: [...input.features],
    limits: { ...input.limits },
    isPublic: input.isPublic ?? true,
    sortOrder: input.sortOrder ?? 0,
    version: input.version ?? 1,
  });
}
