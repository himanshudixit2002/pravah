import { type OrganizationId } from '@pravah/kernel';
import { daysBetween, type LocalDate } from './local-date';

export const AGING_KINDS = ['receivable', 'payable'] as const;
export type AgingKind = (typeof AGING_KINDS)[number];

export const AGING_BUCKETS = ['0_30', '31_60', '61_90', '90_plus'] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];

/**
 * Days past the reference day (the due date, or the document date without one). Documents not yet
 * due count as current, in the first bucket.
 */
export function agingBucket(ageDays: number): AgingBucket {
  if (ageDays <= 30) return '0_30';
  if (ageDays <= 60) return '31_60';
  if (ageDays <= 90) return '61_90';
  return '90_plus';
}

/**
 * An open document. `outstanding` is what is owed now: snapshots are taken by the daily job for
 * the current day, so payments made after `asOf` never need to be added back.
 */
export interface AgingItem {
  readonly documentDay: LocalDate;
  readonly dueDay: LocalDate | null;
  readonly outstanding: bigint;
  readonly currency: string;
}

export interface AgingSnapshot {
  readonly organizationId: OrganizationId;
  readonly kind: AgingKind;
  readonly snapshotDate: LocalDate;
  readonly currency: string;
  readonly total: bigint;
  readonly buckets: Readonly<Record<AgingBucket, bigint>>;
  readonly documentCount: number;
}

function emptyBuckets(): Record<AgingBucket, bigint> {
  return { '0_30': 0n, '31_60': 0n, '61_90': 0n, '90_plus': 0n };
}

/**
 * One snapshot per currency of one organization's documents up to `asOf`. A currency whose
 * documents are all settled still gets a (zero) snapshot: "nothing owed" is a value, not a gap.
 */
export function computeAging(
  organizationId: OrganizationId,
  kind: AgingKind,
  asOf: LocalDate,
  items: readonly AgingItem[],
): AgingSnapshot[] {
  const byCurrency = new Map<
    string,
    { total: bigint; buckets: Record<AgingBucket, bigint>; count: number }
  >();
  for (const item of items) {
    if (item.documentDay > asOf) continue;
    const entry = byCurrency.get(item.currency) ?? { total: 0n, buckets: emptyBuckets(), count: 0 };
    byCurrency.set(item.currency, entry);
    if (item.outstanding <= 0n) continue;
    const bucket = agingBucket(daysBetween(item.dueDay ?? item.documentDay, asOf));
    entry.buckets[bucket] += item.outstanding;
    entry.total += item.outstanding;
    entry.count += 1;
  }
  return [...byCurrency.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, entry]) => ({
      organizationId,
      kind,
      snapshotDate: asOf,
      currency,
      total: entry.total,
      buckets: entry.buckets,
      documentCount: entry.count,
    }));
}
