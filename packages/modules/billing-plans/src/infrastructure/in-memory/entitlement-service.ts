import {
  type Clock,
  type EntitlementService,
  type FeatureKey,
  type LimitKey,
  type LimitStatus,
  type OrganizationId,
} from '@pravah/kernel';
import { FALLBACK_PLAN_CODE } from '../../domain/default-plans';
import { effectivePlanCode, entitlementsAllow, entitlementsOf } from '../../domain/entitlements';
import { type PlanCode } from '../../domain/plan';
import { type EntitlementCache, type UsageCounterSource } from '../../domain/ports';
import { buildUsageMeter, usedOf } from '../../domain/usage-meter';
import { type InMemoryBillingStore } from './store';

export interface InMemoryEntitlementServiceOptions {
  /** With a store, answers come from the real plans and subscriptions; without one, from overrides. */
  readonly store?: InMemoryBillingStore;
  readonly usage?: UsageCounterSource;
  readonly clock?: Clock;
  /** What `can` answers when nothing configures the feature (default: allowed). */
  readonly defaultAllow?: boolean;
  readonly fallbackPlanCode?: PlanCode;
}

interface LimitOverride {
  readonly limit: number | null;
  readonly used: number;
}

/**
 * Configurable per test: grant or deny features and set limits per organization, or back it with the
 * in-memory store to exercise the real resolution rules. Records invalidations for handler tests.
 */
export class InMemoryEntitlementService implements EntitlementService, EntitlementCache {
  readonly invalidated: OrganizationId[] = [];
  private readonly features = new Map<OrganizationId, Map<FeatureKey, boolean>>();
  private readonly limits = new Map<OrganizationId, Map<LimitKey, LimitOverride>>();

  constructor(private readonly options: InMemoryEntitlementServiceOptions = {}) {}

  grant(organizationId: OrganizationId, ...features: FeatureKey[]): void {
    for (const feature of features) this.featureBucket(organizationId).set(feature, true);
  }

  deny(organizationId: OrganizationId, ...features: FeatureKey[]): void {
    for (const feature of features) this.featureBucket(organizationId).set(feature, false);
  }

  setLimit(organizationId: OrganizationId, key: LimitKey, limit: number | null, used = 0): void {
    let bucket = this.limits.get(organizationId);
    if (!bucket) {
      bucket = new Map();
      this.limits.set(organizationId, bucket);
    }
    bucket.set(key, { limit, used });
  }

  clearOverrides(organizationId?: OrganizationId): void {
    if (organizationId === undefined) {
      this.features.clear();
      this.limits.clear();
      return;
    }
    this.features.delete(organizationId);
    this.limits.delete(organizationId);
  }

  async can(organizationId: OrganizationId, feature: FeatureKey): Promise<boolean> {
    const override = this.features.get(organizationId)?.get(feature);
    if (override !== undefined) return override;
    const entitlements = this.resolve(organizationId);
    if (entitlements === null) return this.options.defaultAllow ?? true;
    return Promise.resolve(entitlementsAllow(entitlements, feature));
  }

  async limit(organizationId: OrganizationId, key: LimitKey): Promise<LimitStatus> {
    const override = this.limits.get(organizationId)?.get(key);
    if (override !== undefined) return buildUsageMeter(key, override.limit, override.used);
    const entitlements = this.resolve(organizationId);
    const counts = this.options.usage
      ? await this.options.usage.counts(organizationId, [key])
      : null;
    const used = counts?.ok ? usedOf(counts.value, key) : 0;
    return buildUsageMeter(key, entitlements?.limits[key] ?? null, used);
  }

  invalidate(organizationId: OrganizationId): void {
    this.invalidated.push(organizationId);
  }

  private resolve(organizationId: OrganizationId) {
    const store = this.options.store;
    if (!store) return null;
    const now = (this.options.clock ?? store.clock).now();
    const code = effectivePlanCode(
      store.subscriptionOf(organizationId),
      now,
      this.options.fallbackPlanCode ?? FALLBACK_PLAN_CODE,
    );
    const plan = store.plans.get(code);
    return plan === undefined ? null : entitlementsOf(plan);
  }

  private featureBucket(organizationId: OrganizationId): Map<FeatureKey, boolean> {
    let bucket = this.features.get(organizationId);
    if (!bucket) {
      bucket = new Map();
      this.features.set(organizationId, bucket);
    }
    return bucket;
  }
}
