import { type PlanDto, type UsageMeterDto } from '@pravah/billing-plans';
import { FEATURE_KEYS, LIMIT_KEYS, type FeatureKey, type LimitKey } from '@pravah/kernel';

/**
 * The billing page's plan picker and usage meters, as plain data. Prices compare in minor units
 * (bigint) for the subscription's cycle, the same rule billing-plans uses to tell an upgrade from
 * a downgrade.
 */
export type BillingCycle = 'month' | 'year';
export type PlanRelation = 'current' | 'upgrade' | 'downgrade';

export interface PlanColumn {
  readonly code: string;
  readonly name: string;
  readonly description: string | null;
  readonly price: PlanDto['priceMonth'];
  readonly relation: PlanRelation;
  readonly trialDays: number;
  readonly features: ReadonlySet<FeatureKey>;
  /** `null`: unlimited. A limit the plan never set is unlimited too. */
  readonly limits: Readonly<Record<LimitKey, number | null>>;
}

function priceFor(plan: PlanDto, cycle: BillingCycle): PlanDto['priceMonth'] {
  return cycle === 'year' ? plan.priceYear : plan.priceMonth;
}

export function relationTo(
  plan: PlanDto,
  current: PlanDto | undefined,
  cycle: BillingCycle,
): PlanRelation {
  if (current === undefined) return 'upgrade';
  if (plan.code === current.code) return 'current';
  return BigInt(priceFor(plan, cycle).amount) > BigInt(priceFor(current, cycle).amount)
    ? 'upgrade'
    : 'downgrade';
}

/** Public plans in their configured order, each related to the current plan. */
export function planColumns(
  plans: readonly PlanDto[],
  currentPlanCode: string,
  cycle: BillingCycle,
): PlanColumn[] {
  const current = plans.find((plan) => plan.code === currentPlanCode);
  return [...plans]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code))
    .map((plan) => ({
      code: plan.code,
      name: plan.name,
      description: plan.description,
      price: priceFor(plan, cycle),
      relation: relationTo(plan, current, cycle),
      trialDays: plan.trialDays,
      features: new Set(plan.features),
      limits: Object.fromEntries(
        LIMIT_KEYS.map((key) => [key, plan.limits[key] ?? null]),
      ) as Record<LimitKey, number | null>,
    }));
}

/** Feature rows worth a line in the comparison: those at least one plan includes, in kernel order. */
export function comparedFeatures(columns: readonly PlanColumn[]): FeatureKey[] {
  return FEATURE_KEYS.filter((feature) => columns.some((column) => column.features.has(feature)));
}

export type MeterTone = 'primary' | 'warning' | 'destructive';

/** Near the limit (80 %) warns; at the limit the meter turns red and offers the upgrade. */
export const METER_WARNING_PERCENT = 80;

export function meterTone(meter: UsageMeterDto): MeterTone {
  if (meter.exhausted) return 'destructive';
  if (meter.percentUsed !== null && meter.percentUsed >= METER_WARNING_PERCENT) return 'warning';
  return 'primary';
}

export function needsUpgrade(meter: UsageMeterDto): boolean {
  return meterTone(meter) !== 'primary';
}
