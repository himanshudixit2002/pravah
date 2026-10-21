import {
  LIMIT_KEYS,
  systemClock,
  type Clock,
  type EntitlementService,
  type FeatureKey,
  type LimitKey,
  type LimitStatus,
  type Logger,
  type OrganizationId,
  noopLogger,
} from '@pravah/kernel';
import { entitlementsAllow, type Entitlements } from '../../domain/entitlements';
import { type EntitlementCache, type UsageCounterSource } from '../../domain/ports';
import { buildUsageMeter, usedOf } from '../../domain/usage-meter';
import { type BillingDb } from './client';
import { EntitlementsJsonSchema, isFeatureKey } from './rows';
import { callRpc } from './rpc';
import { SupabaseUsageCounterSource } from './usage-counter-source';

export const DEFAULT_ENTITLEMENT_TTL_MS = 60_000;

export interface SupabaseEntitlementServiceOptions {
  readonly clock?: Clock;
  readonly ttlMs?: number;
  readonly usage?: UsageCounterSource;
  readonly logger?: Logger;
}

interface CacheEntry {
  readonly expiresAt: number;
  readonly entitlements: Entitlements;
}

/**
 * `billing_entitlements(p_org)` (security definer, any member) resolved once per organization and
 * cached for 60 s; `SubscriptionChanged` invalidates it. Limits always count usage live. A database
 * failure fails closed: no feature, nothing remaining.
 */
export class SupabaseEntitlementService implements EntitlementService, EntitlementCache {
  private readonly cache = new Map<OrganizationId, CacheEntry>();
  private readonly clock: Clock;
  private readonly ttlMs: number;
  private readonly usage: UsageCounterSource;
  private readonly logger: Logger;

  constructor(
    private readonly db: BillingDb,
    options: SupabaseEntitlementServiceOptions = {},
  ) {
    this.clock = options.clock ?? systemClock;
    this.ttlMs = options.ttlMs ?? DEFAULT_ENTITLEMENT_TTL_MS;
    this.usage = options.usage ?? new SupabaseUsageCounterSource(db);
    this.logger = options.logger ?? noopLogger;
  }

  async can(organizationId: OrganizationId, feature: FeatureKey): Promise<boolean> {
    const entitlements = await this.entitlements(organizationId);
    return entitlements === null ? false : entitlementsAllow(entitlements, feature);
  }

  async limit(organizationId: OrganizationId, key: LimitKey): Promise<LimitStatus> {
    const entitlements = await this.entitlements(organizationId);
    if (entitlements === null) return buildUsageMeter(key, 0, 0);
    const counts = await this.usage.counts(organizationId, [key]);
    if (!counts.ok) {
      this.logger.error('usage count failed; failing closed', {
        organizationId,
        key,
        code: counts.error.code,
      });
      return buildUsageMeter(key, 0, 0);
    }
    return buildUsageMeter(key, entitlements.limits[key], usedOf(counts.value, key));
  }

  invalidate(organizationId: OrganizationId): void {
    this.cache.delete(organizationId);
  }

  /** Cached snapshot for tests and diagnostics; null when not cached or expired. */
  cached(organizationId: OrganizationId): Entitlements | null {
    const entry = this.cache.get(organizationId);
    return entry !== undefined && entry.expiresAt > this.clock.now().getTime()
      ? entry.entitlements
      : null;
  }

  private async entitlements(organizationId: OrganizationId): Promise<Entitlements | null> {
    const hit = this.cached(organizationId);
    if (hit !== null) return hit;
    const json = await callRpc(
      this.db,
      'billing_entitlements',
      { p_org: organizationId },
      EntitlementsJsonSchema,
    );
    if (!json.ok) {
      this.logger.error('entitlements lookup failed; failing closed', {
        organizationId,
        code: json.error.code,
      });
      return null;
    }
    // `billing_entitlements` only lists the plan_limits rows that exist; a key the plan never set is
    // unlimited (plan.ts), so every kernel limit gets an explicit null instead of staying undefined
    // (which buildUsageMeter would turn into NaN and the kernel into LIMIT_EXCEEDED).
    const limits = Object.fromEntries(
      LIMIT_KEYS.map((key) => [key, json.value.limits[key] ?? null]),
    ) as Record<LimitKey, number | null>;
    const entitlements: Entitlements = {
      planCode: json.value.effectivePlanCode,
      features: json.value.features.filter(isFeatureKey),
      limits,
    };
    this.cache.set(organizationId, {
      expiresAt: this.clock.now().getTime() + this.ttlMs,
      entitlements,
    });
    return entitlements;
  }
}
