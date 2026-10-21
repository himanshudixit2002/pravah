import {
  LIMIT_KEYS,
  ok,
  type AsyncResult,
  type LimitKey,
  type OrganizationId,
} from '@pravah/kernel';
import { type UsageCounterSource } from '../../domain/ports';
import { type UsageCounts } from '../../domain/usage-meter';

/** Counts configured per test or demo; `increment` lets a scenario cross a limit step by step. */
export class InMemoryUsageCounterSource implements UsageCounterSource {
  private readonly byOrganization = new Map<OrganizationId, Map<LimitKey, number>>();

  set(organizationId: OrganizationId, key: LimitKey, value: number): void {
    this.bucket(organizationId).set(key, value);
  }

  increment(organizationId: OrganizationId, key: LimitKey, by = 1): number {
    const bucket = this.bucket(organizationId);
    const next = (bucket.get(key) ?? 0) + by;
    bucket.set(key, next);
    return next;
  }

  counts(
    organizationId: OrganizationId,
    keys: readonly LimitKey[] = LIMIT_KEYS,
  ): AsyncResult<UsageCounts> {
    const bucket = this.byOrganization.get(organizationId);
    const counts: Partial<Record<LimitKey, number>> = {};
    for (const key of keys) counts[key] = bucket?.get(key) ?? 0;
    return Promise.resolve(ok(counts));
  }

  private bucket(organizationId: OrganizationId): Map<LimitKey, number> {
    let bucket = this.byOrganization.get(organizationId);
    if (!bucket) {
      bucket = new Map();
      this.byOrganization.set(organizationId, bucket);
    }
    return bucket;
  }
}
