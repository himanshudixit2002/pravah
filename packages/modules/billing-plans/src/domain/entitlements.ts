import { LIMIT_KEYS, type FeatureKey, type LimitKey } from '@pravah/kernel';
import { type BillingCycle } from './billing-cycle';
import { FALLBACK_PLAN_CODE } from './default-plans';
import {
  cheapestPlanUnlocking,
  planLimit,
  planPrice,
  type EntitlementTarget,
  type Plan,
  type PlanCode,
  type PlanLimits,
} from './plan';
import { type SubscriptionProps } from './subscription-props';
import { prorate, type Proration } from './proration';

/**
 * Which plan's entitlements apply right now, mirrored by `billing_entitlements` in SQL:
 * trialing and active use the subscription's plan; past_due keeps it until `graceUntil`; cancelled,
 * expired, lapsed grace and "no subscription yet" fall back to the free plan, never to nothing.
 */
export function effectivePlanCode(
  subscription: SubscriptionProps | null,
  now: Date,
  fallback: PlanCode = FALLBACK_PLAN_CODE,
): PlanCode {
  if (subscription === null) return fallback;
  switch (subscription.status) {
    case 'trialing':
    case 'active':
      return subscription.planCode;
    case 'past_due':
      return subscription.graceUntil !== null && subscription.graceUntil.getTime() > now.getTime()
        ? subscription.planCode
        : fallback;
    case 'cancelled':
    case 'expired':
      return fallback;
  }
}

/** Snapshot of what an organization may use; what the entitlement service caches per organization. */
export interface Entitlements {
  readonly planCode: PlanCode;
  readonly features: readonly FeatureKey[];
  readonly limits: Readonly<Record<LimitKey, number | null>>;
}

export function entitlementsOf(plan: Plan): Entitlements {
  const limits = Object.fromEntries(LIMIT_KEYS.map((key) => [key, planLimit(plan, key)])) as Record<
    LimitKey,
    number | null
  >;
  return { planCode: plan.code, features: [...plan.features], limits };
}

export function entitlementsAllow(entitlements: Entitlements, feature: FeatureKey): boolean {
  return entitlements.features.includes(feature);
}

/** Data the UI needs to turn a blocked action into an upgrade offer instead of a dead end. */
export interface UpgradePrompt {
  readonly target: EntitlementTarget;
  readonly currentPlanCode: PlanCode;
  readonly recommendedPlan: Plan;
  readonly billingCycle: BillingCycle;
  /** What the upgrade costs now (proration against the current period), or null when no live period. */
  readonly proration: Proration | null;
  /** Everything the recommended plan adds on top of the current plan. */
  readonly unlockedFeatures: readonly FeatureKey[];
  readonly raisedLimits: PlanLimits;
}

export function buildUpgradePrompt(input: {
  readonly plans: readonly Plan[];
  readonly currentPlan: Plan;
  readonly subscription: SubscriptionProps | null;
  readonly target: EntitlementTarget;
  readonly now: Date;
}): UpgradePrompt | null {
  const cycle = input.subscription?.billingCycle ?? 'month';
  const recommended = cheapestPlanUnlocking(input.plans, input.target, {
    cycle,
    above: input.currentPlan,
  });
  if (recommended === null) return null;
  const unlockedFeatures = recommended.features.filter(
    (f) => !input.currentPlan.features.includes(f),
  );
  const raisedLimits: Partial<Record<LimitKey, number | null>> = {};
  for (const key of LIMIT_KEYS) {
    const before = planLimit(input.currentPlan, key);
    const after = planLimit(recommended, key);
    if (before !== null && (after === null || after > before)) raisedLimits[key] = after;
  }
  const live =
    input.subscription !== null &&
    (input.subscription.status === 'active' || input.subscription.status === 'trialing');
  const proration = live
    ? prorate({
        currentPrice: planPrice(input.currentPlan, cycle),
        newPrice: planPrice(recommended, cycle),
        periodStart: input.subscription.currentPeriodStart,
        periodEnd: input.subscription.currentPeriodEnd,
        now: input.now,
      })
    : null;
  return {
    target: input.target,
    currentPlanCode: input.currentPlan.code,
    recommendedPlan: recommended,
    billingCycle: cycle,
    proration,
    unlockedFeatures,
    raisedLimits,
  };
}
