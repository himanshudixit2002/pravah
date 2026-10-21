import { unwrapOrThrow, type FeatureKey } from '@pravah/kernel';
import { createPlan, type Plan, type PlanInput } from './plan';

/**
 * The three default plans from SPEC "Plans and entitlements", as seeded by the migration. Kept here so
 * the in-memory adapter, demos and tests use exactly what production starts with; the pgTAP suite
 * checks the SQL seed against the same numbers.
 */
export const DEFAULT_PLAN_CODES = { starter: 'starter', growth: 'growth', pro: 'pro' } as const;

/** Free fallback every organization drops to when its subscription ends. */
export const FALLBACK_PLAN_CODE = DEFAULT_PLAN_CODES.starter;

/** Length of the Pro trial offered at registration. */
export const DEFAULT_TRIAL_DAYS = 14;

const STARTER_FEATURES: readonly FeatureKey[] = ['accounting.basic', 'inventory.basic', 'coupons'];

const GROWTH_FEATURES: readonly FeatureKey[] = [
  ...STARTER_FEATURES,
  'accounting.full',
  'inventory.full',
  'pos',
  'vouchers',
  'gifts',
  'loyalty',
  'marketplace.showcase',
];

const PRO_FEATURES: readonly FeatureKey[] = [
  ...GROWTH_FEATURES,
  'accounting.advanced',
  'inventory.advanced',
  'lucky_draws',
  'instant_win',
  'referrals',
  'campaign_simulation',
  'marketplace.priority',
  'marketplace.custom_theme',
  'api_access',
  'advanced_analytics',
  'priority_support',
  'accountant_workspace',
  'multi_branch_consolidation',
];

export const DEFAULT_PLAN_INPUTS: readonly PlanInput[] = [
  {
    code: DEFAULT_PLAN_CODES.starter,
    name: 'Starter',
    description: 'Free forever: billing, basic stock, coupons and a marketplace listing',
    priceMonthMinor: 0,
    priceYearMinor: 0,
    trialDays: 0,
    features: STARTER_FEATURES,
    limits: { locations: 1, staff: 2, products: 50, invoices_per_month: 100, active_campaigns: 1 },
    sortOrder: 10,
  },
  {
    code: DEFAULT_PLAN_CODES.growth,
    name: 'Growth',
    description: 'Full accounting, inventory and POS, vouchers, gifts and loyalty',
    priceMonthMinor: 99_900,
    priceYearMinor: 999_000,
    trialDays: 0,
    features: GROWTH_FEATURES,
    limits: {
      locations: 3,
      staff: 10,
      products: null,
      invoices_per_month: 2000,
      active_campaigns: 5,
    },
    sortOrder: 20,
  },
  {
    code: DEFAULT_PLAN_CODES.pro,
    name: 'Pro',
    description: 'Everything, unlimited: draws, instant win, referrals, API, analytics',
    priceMonthMinor: 299_900,
    priceYearMinor: 2_999_000,
    trialDays: DEFAULT_TRIAL_DAYS,
    features: PRO_FEATURES,
    limits: {
      locations: null,
      staff: null,
      products: null,
      invoices_per_month: null,
      active_campaigns: null,
    },
    sortOrder: 30,
  },
];

export function defaultPlans(): Plan[] {
  return DEFAULT_PLAN_INPUTS.map((input) => unwrapOrThrow(createPlan(input)));
}
