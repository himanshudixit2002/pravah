import { LIMIT_KEYS, type LimitKey, type LimitStatus } from '@pravah/kernel';
import { planLimit, type Plan } from './plan';

/** Live counts per limit, produced by `UsageCounterSource` (SQL counts in production). */
export type UsageCounts = Readonly<Partial<Record<LimitKey, number>>>;

/** One dashboard meter: how much of a limit is used. `percentUsed` is null when unlimited. */
export interface UsageMeter extends LimitStatus {
  readonly percentUsed: number | null;
  readonly exhausted: boolean;
}

export function usedOf(counts: UsageCounts, key: LimitKey): number {
  return counts[key] ?? 0;
}

export function buildUsageMeter(key: LimitKey, limit: number | null, used: number): UsageMeter {
  const safeUsed = Math.max(0, used);
  if (limit === null) {
    return {
      key,
      limit: null,
      used: safeUsed,
      remaining: null,
      percentUsed: null,
      exhausted: false,
    };
  }
  const remaining = Math.max(limit - safeUsed, 0);
  const percentUsed = limit === 0 ? 100 : Math.min(100, Math.round((safeUsed / limit) * 100));
  return { key, limit, used: safeUsed, remaining, percentUsed, exhausted: remaining === 0 };
}

export function limitStatusOf(plan: Plan, key: LimitKey, counts: UsageCounts): UsageMeter {
  return buildUsageMeter(key, planLimit(plan, key), usedOf(counts, key));
}

/** Every limit of the plan with its usage, in the kernel's canonical order. */
export function usageMeters(plan: Plan, counts: UsageCounts): UsageMeter[] {
  return LIMIT_KEYS.map((key) => limitStatusOf(plan, key, counts));
}
