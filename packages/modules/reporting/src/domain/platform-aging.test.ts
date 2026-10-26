import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { agingBucket, computeAging } from './aging';
import {
  PLATFORM_CURRENCY,
  countsTowardMrr,
  monthlyRecurringRevenue,
  platformDelta,
  subscriptionMrr,
  subscriptionSupersedes,
  totalMrr,
  type SubscriptionChange,
} from './platform';
import { ORG_A, ORG_B, day } from './testing/fixtures';

describe('MRR', () => {
  it('normalises yearly prices to a month, rounding half up', () => {
    expect(
      monthlyRecurringRevenue({
        planCode: 'growth',
        cycle: 'month',
        amount: Money.of(99_900, 'INR'),
      }).amount,
    ).toBe(99_900n);
    expect(
      monthlyRecurringRevenue({
        planCode: 'growth',
        cycle: 'year',
        amount: Money.of(999_000, 'INR'),
      }).amount,
    ).toBe(83_250n);
    expect(
      monthlyRecurringRevenue({ planCode: 'x', cycle: 'year', amount: Money.of(1_000, 'INR') })
        .amount,
    ).toBe(83n);
    expect(
      monthlyRecurringRevenue({ planCode: 'x', cycle: 'year', amount: Money.of(1_002, 'INR') })
        .amount,
    ).toBe(84n);
  });

  it('counts paying subscriptions only', () => {
    const price = { planCode: 'pro', cycle: 'month' as const, amount: Money.of(299_900, 'INR') };
    expect(countsTowardMrr('active')).toBe(true);
    expect(countsTowardMrr('past_due')).toBe(true);
    expect(subscriptionMrr('trialing', price)).toBe(0n);
    expect(subscriptionMrr('cancelled', price)).toBe(0n);
    expect(subscriptionMrr('active', price)).toBe(299_900n);
    expect(subscriptionMrr('active', null)).toBe(0n);
  });

  it('keeps the latest subscription change, ties broken by event id', () => {
    const older: SubscriptionChange = {
      organizationId: ORG_A,
      planCode: 'growth',
      status: 'active',
      effectiveAt: new Date('2026-10-01T00:00:00Z'),
      eventId: 'b',
      mrr: 99_900n,
      currency: 'INR',
    };
    const newer = {
      ...older,
      planCode: 'pro',
      effectiveAt: new Date('2026-10-02T00:00:00Z'),
      eventId: 'a',
    };
    expect(subscriptionSupersedes(newer, older)).toBe(false);
    expect(subscriptionSupersedes(older, newer)).toBe(true);
    expect(subscriptionSupersedes(older, { ...older, eventId: 'c' })).toBe(true);
    expect(subscriptionSupersedes(null, older)).toBe(true);
    expect(
      totalMrr([
        older,
        { ...older, organizationId: ORG_B, mrr: 1n },
        { ...older, currency: 'USD' },
      ]),
    ).toBe(99_901n);
    expect(PLATFORM_CURRENCY).toBe('INR');
  });

  it('defaults platform deltas to zero', () => {
    expect(platformDelta(day('2026-10-20'), { signups: 1 })).toEqual({
      day: '2026-10-20',
      signups: 1,
      newOrgs: 0,
      campaignsActivated: 0,
      vouchersIssued: 0,
      vouchersRedeemed: 0,
      onlinePayments: 0n,
      billingRevenue: 0n,
    });
  });
});

describe('ageing', () => {
  it('buckets by days past due', () => {
    expect(agingBucket(-5)).toBe('0_30');
    expect(agingBucket(30)).toBe('0_30');
    expect(agingBucket(31)).toBe('31_60');
    expect(agingBucket(60)).toBe('31_60');
    expect(agingBucket(90)).toBe('61_90');
    expect(agingBucket(91)).toBe('90_plus');
  });

  it('sums open documents per currency as of a day', () => {
    const asOf = day('2026-10-26');
    const snapshots = computeAging(ORG_A, 'receivable', asOf, [
      {
        documentDay: day('2026-10-01'),
        dueDay: day('2026-10-31'),
        outstanding: 1_000n,
        currency: 'INR',
      },
      {
        documentDay: day('2026-07-01'),
        dueDay: day('2026-07-15'),
        outstanding: 2_000n,
        currency: 'INR',
      },
      { documentDay: day('2026-06-01'), dueDay: null, outstanding: 3_000n, currency: 'INR' },
      {
        documentDay: day('2026-09-01'),
        dueDay: day('2026-09-10'),
        outstanding: 0n,
        currency: 'INR',
      },
      { documentDay: day('2026-10-27'), dueDay: null, outstanding: 9_000n, currency: 'INR' },
      { documentDay: day('2026-10-01'), dueDay: null, outstanding: 50n, currency: 'USD' },
    ]);
    expect(snapshots).toEqual([
      {
        organizationId: ORG_A,
        kind: 'receivable',
        snapshotDate: '2026-10-26',
        currency: 'INR',
        total: 6_000n,
        buckets: { '0_30': 1_000n, '31_60': 0n, '61_90': 0n, '90_plus': 5_000n },
        documentCount: 3,
      },
      expect.objectContaining({ currency: 'USD', total: 50n, documentCount: 1 }),
    ]);
  });

  it('writes a zero snapshot when everything is settled', () => {
    const settled = computeAging(ORG_A, 'payable', day('2026-10-26'), [
      { documentDay: day('2026-10-01'), dueDay: null, outstanding: 0n, currency: 'INR' },
    ]);
    expect(settled).toEqual([
      expect.objectContaining({ currency: 'INR', total: 0n, documentCount: 0 }),
    ]);
    expect(computeAging(ORG_A, 'payable', day('2026-10-26'), [])).toEqual([]);
  });
});
