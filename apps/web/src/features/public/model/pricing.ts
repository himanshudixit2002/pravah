import { FEATURE_KEYS, LIMIT_KEYS, type FeatureKey, type LimitKey, type MoneyJson } from '@pravah/kernel';

/**
 * The pricing page's comparison table, built from the plans billing-plans publishes (plans are data:
 * an admin edit changes this page without a deploy). Features are grouped the way the SPEC's plan
 * table reads; limits show a number or "unlimited".
 */
export interface PricingPlanInput {
  readonly code: string;
  readonly name: string;
  readonly description: string | null;
  readonly priceMonth: MoneyJson;
  readonly priceYear: MoneyJson;
  readonly trialDays: number;
  readonly features: readonly FeatureKey[];
  readonly limits: Partial<Record<LimitKey, number | null>>;
  readonly isPublic: boolean;
  readonly sortOrder: number;
}

export interface PricingPlan extends PricingPlanInput {
  readonly isFree: boolean;
  /** Whole percent saved by paying yearly instead of twelve months. */
  readonly yearlySavingPercent: number | null;
  /** The plan the page highlights: the first paid plan that offers a trial. */
  readonly highlighted: boolean;
}

export const FEATURE_GROUPS = ['accounting', 'inventory', 'rewards', 'marketplace', 'extras'] as const;
export type FeatureGroup = (typeof FEATURE_GROUPS)[number];

const GROUP_OF: Record<FeatureKey, FeatureGroup> = {
  'accounting.basic': 'accounting',
  'accounting.full': 'accounting',
  'accounting.advanced': 'accounting',
  accountant_workspace: 'accounting',
  multi_branch_consolidation: 'accounting',
  'inventory.basic': 'inventory',
  'inventory.full': 'inventory',
  'inventory.advanced': 'inventory',
  pos: 'inventory',
  coupons: 'rewards',
  vouchers: 'rewards',
  gifts: 'rewards',
  loyalty: 'rewards',
  lucky_draws: 'rewards',
  instant_win: 'rewards',
  referrals: 'rewards',
  campaign_simulation: 'rewards',
  'marketplace.showcase': 'marketplace',
  'marketplace.priority': 'marketplace',
  'marketplace.custom_theme': 'marketplace',
  api_access: 'extras',
  advanced_analytics: 'extras',
  priority_support: 'extras',
};

export interface FeatureRow {
  readonly feature: FeatureKey;
  /** One flag per plan, in plan order. */
  readonly included: readonly boolean[];
}

export interface FeatureSection {
  readonly group: FeatureGroup;
  readonly rows: readonly FeatureRow[];
}

export type LimitCell = { readonly kind: 'unlimited' } | { readonly kind: 'count'; readonly value: number };

export interface LimitRow {
  readonly limit: LimitKey;
  readonly cells: readonly LimitCell[];
}

export interface PricingTable {
  readonly plans: readonly PricingPlan[];
  readonly limits: readonly LimitRow[];
  readonly features: readonly FeatureSection[];
}

function yearlySaving(plan: PricingPlanInput): number | null {
  const monthly = BigInt(plan.priceMonth.amount) * 12n;
  const yearly = BigInt(plan.priceYear.amount);
  if (monthly <= 0n || yearly >= monthly || plan.priceYear.currency !== plan.priceMonth.currency) return null;
  const percent = Number(((monthly - yearly) * 100n) / monthly);
  return percent >= 1 ? percent : null;
}

function limitCell(value: number | null | undefined): LimitCell {
  return value === null || value === undefined ? { kind: 'unlimited' } : { kind: 'count', value };
}

export function buildPricingTable(input: readonly PricingPlanInput[]): PricingTable {
  const ordered = input
    .filter((plan) => plan.isPublic)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
  const highlightCode =
    ordered.find((plan) => BigInt(plan.priceMonth.amount) > 0n && plan.trialDays > 0)?.code ?? null;
  const plans: PricingPlan[] = ordered.map((plan) => ({
    ...plan,
    isFree: BigInt(plan.priceMonth.amount) === 0n && BigInt(plan.priceYear.amount) === 0n,
    yearlySavingPercent: yearlySaving(plan),
    highlighted: plan.code === highlightCode,
  }));
  const offered = new Set(plans.flatMap((plan) => plan.features));
  const features = FEATURE_GROUPS.map((group) => ({
    group,
    rows: FEATURE_KEYS.filter((feature) => GROUP_OF[feature] === group && offered.has(feature)).map(
      (feature) => ({ feature, included: plans.map((plan) => plan.features.includes(feature)) }),
    ),
  })).filter((section) => section.rows.length > 0);
  const limits = LIMIT_KEYS.map((limit) => ({
    limit,
    cells: plans.map((plan) => limitCell(plan.limits[limit])),
  }));
  return { plans, limits, features };
}
