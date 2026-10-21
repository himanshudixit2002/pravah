import { type CustomerId, type Money, type OrganizationId } from '@pravah/kernel';
import { type CustomerProps } from './customer';
import { type SegmentProps } from './segment';
import { daysAgo, evaluateSegment, type SegmentFacts } from './segment-dsl';
import { emptyStats, type CustomerStats } from './stats';
import { type SegmentId } from './types';

/** What the rewards rule engine asks about a customer. */
export interface CustomerFacts {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly visitCount: number;
  readonly lifetimeSpend: Money;
  readonly outstanding: Money;
  readonly firstPurchaseAt: Date | null;
  readonly lastPurchaseAt: Date | null;
  readonly segmentIds: readonly SegmentId[];
  readonly segmentKeys: readonly string[];
  readonly tags: readonly string[];
  readonly isB2b: boolean;
  readonly birthday: string | null;
  readonly linkedUserId: string | null;
}

export function segmentFactsOf(
  customer: CustomerProps,
  stats: CustomerStats | null,
  city: string | null,
  now: Date,
): SegmentFacts {
  const s = stats ?? emptyStats(customer.organizationId, customer.id, now);
  return {
    lifetimeSpendMinor: s.lifetimeSpend.amount,
    visitCount: s.visitCount,
    lastPurchaseDaysAgo: daysAgo(s.lastPurchaseAt, now),
    firstPurchaseDaysAgo: daysAgo(s.firstPurchaseAt, now),
    tags: customer.tags,
    city,
    isB2b: customer.isB2b,
  };
}

/** Segments (live ones only) the customer belongs to right now. */
export function segmentsMatching(
  segments: readonly SegmentProps[],
  facts: SegmentFacts,
): readonly SegmentProps[] {
  return segments.filter((s) => s.deletedAt === null && evaluateSegment(s.conditions, facts));
}

export function buildCustomerFacts(
  customer: CustomerProps,
  stats: CustomerStats | null,
  segments: readonly SegmentProps[],
  city: string | null,
  now: Date,
): CustomerFacts {
  const s = stats ?? emptyStats(customer.organizationId, customer.id, now);
  const matching = segmentsMatching(segments, segmentFactsOf(customer, stats, city, now));
  return {
    organizationId: customer.organizationId,
    customerId: customer.id,
    visitCount: s.visitCount,
    lifetimeSpend: s.lifetimeSpend,
    outstanding: s.outstanding,
    firstPurchaseAt: s.firstPurchaseAt,
    lastPurchaseAt: s.lastPurchaseAt,
    segmentIds: matching.map((m) => m.id),
    segmentKeys: matching.map((m) => m.key),
    tags: customer.tags,
    isB2b: customer.isB2b,
    birthday: customer.birthday,
    linkedUserId: customer.userId,
  };
}
