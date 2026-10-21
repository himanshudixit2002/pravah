import { CommonErrors, type DomainError } from './domain-error';
import { type OrganizationId } from './ids';
import { err, ok, type AsyncResult, type Result } from './result';

/** Feature flags a plan can include. Plans are data; these keys are the vocabulary. */
export const FEATURE_KEYS = [
  'accounting.basic',
  'accounting.full',
  'accounting.advanced',
  'inventory.basic',
  'inventory.full',
  'inventory.advanced',
  'pos',
  'coupons',
  'vouchers',
  'gifts',
  'loyalty',
  'lucky_draws',
  'instant_win',
  'referrals',
  'campaign_simulation',
  'marketplace.showcase',
  'marketplace.priority',
  'marketplace.custom_theme',
  'api_access',
  'advanced_analytics',
  'priority_support',
  'accountant_workspace',
  'multi_branch_consolidation',
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

/** Numeric limits a plan can set. `null` remaining means unlimited. */
export const LIMIT_KEYS = [
  'locations',
  'staff',
  'products',
  'invoices_per_month',
  'active_campaigns',
] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

export interface LimitStatus {
  readonly key: LimitKey;
  readonly limit: number | null;
  readonly used: number;
  /** `null` means unlimited. */
  readonly remaining: number | null;
}

/**
 * Port: "can organization X use feature F?" and "how much of limit L is left?".
 * Implemented by billing-plans; consumed by every module that gates functionality.
 */
export interface EntitlementService {
  can(organizationId: OrganizationId, feature: FeatureKey): Promise<boolean>;
  limit(organizationId: OrganizationId, limit: LimitKey): Promise<LimitStatus>;
}

export function requireFeature(allowed: boolean, feature: FeatureKey): Result<void, DomainError> {
  return allowed ? ok() : err(CommonErrors.FeatureNotInPlan({ feature }));
}

export function requireRemaining(status: LimitStatus, needed = 1): Result<void, DomainError> {
  if (status.remaining === null || status.remaining >= needed) return ok();
  return err(
    CommonErrors.LimitExceeded({ limit: status.key, max: status.limit, used: status.used }),
  );
}

/** Convenience for use cases: check a feature through the service and return a Result. */
export async function ensureFeature(
  service: EntitlementService,
  organizationId: OrganizationId,
  feature: FeatureKey,
): AsyncResult<void> {
  return requireFeature(await service.can(organizationId, feature), feature);
}

export async function ensureRemaining(
  service: EntitlementService,
  organizationId: OrganizationId,
  limit: LimitKey,
  needed = 1,
): AsyncResult<void> {
  return requireRemaining(await service.limit(organizationId, limit), needed);
}

/** Everything allowed, nothing limited: for tests and the service role. */
export const unlimitedEntitlements: EntitlementService = {
  can: () => Promise.resolve(true),
  limit: (_org, key) => Promise.resolve({ key, limit: null, used: 0, remaining: null }),
};
