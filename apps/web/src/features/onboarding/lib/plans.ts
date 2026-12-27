import { type PlanDto } from '@pravah/billing-plans';
import { FEATURE_KEYS, LIMIT_KEYS, type FeatureKey, type LimitKey } from '@pravah/kernel';

/** Highlighted on the plan cards: the plan most small shops outgrow Starter into. */
export const RECOMMENDED_PLAN_CODE = 'growth';

export function sortPlans(plans: readonly PlanDto[]): PlanDto[] {
  return [...plans].sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
}

export function isFree(plan: Pick<PlanDto, 'priceMonth'>): boolean {
  return /^0+$/.test(plan.priceMonth.amount);
}

export interface TrialOffer {
  readonly planCode: string;
  readonly planName: string;
  readonly days: number;
}

/** The free trial offered at registration: the highest public plan that has trial days (Pro). */
export function trialOffer(plans: readonly PlanDto[]): TrialOffer | null {
  const offer = sortPlans(plans)
    .reverse()
    .find((plan) => plan.trialDays > 0);
  return offer ? { planCode: offer.code, planName: offer.name, days: offer.trialDays } : null;
}

/** A trial is of a higher tier than the chosen plan; choosing the trial plan itself needs none. */
export function canTrial(
  plans: readonly PlanDto[],
  chosenCode: string,
  offer: TrialOffer | null,
): offer is TrialOffer {
  if (!offer) return false;
  const chosen = plans.find((plan) => plan.code === chosenCode);
  const trial = plans.find((plan) => plan.code === offer.planCode);
  return Boolean(chosen && trial && chosen.sortOrder < trial.sortOrder);
}

/** `accounting.basic` → `accounting_basic`: next-intl reads dots in keys as nesting. */
export function featureMessageKey(feature: FeatureKey): string {
  return feature.replace(/\./g, '_');
}

export type ComparisonRow =
  | { readonly kind: 'limit'; readonly key: LimitKey; readonly values: readonly (number | null)[] }
  | { readonly kind: 'feature'; readonly key: FeatureKey; readonly values: readonly boolean[] };

/**
 * The feature/limit table under the plan cards: every limit any plan sets (null = unlimited), then
 * every feature any plan includes, in the kernel's order, one value per plan.
 */
export function comparisonRows(plans: readonly PlanDto[]): ComparisonRow[] {
  const sorted = sortPlans(plans);
  const limits: ComparisonRow[] = LIMIT_KEYS.filter((key) =>
    sorted.some((plan) => key in plan.limits),
  ).map((key) => ({ kind: 'limit', key, values: sorted.map((plan) => plan.limits[key] ?? null) }));
  const features: ComparisonRow[] = FEATURE_KEYS.filter((key) =>
    sorted.some((plan) => plan.features.includes(key)),
  ).map((key) => ({
    kind: 'feature',
    key,
    values: sorted.map((plan) => plan.features.includes(key)),
  }));
  return [...limits, ...features];
}
