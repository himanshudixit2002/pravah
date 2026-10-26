import { describe, expect, it } from 'vitest';
import { applyClaimChange, claimCounter, isAwaitingReview, type ClaimChange } from './claims';
import { applyDrawChange, drawEntries, isUpcomingDraw, type DrawChange } from './draws';
import { applyOrderChange, isOpenOrder, orderPlacementMeasures, type OrderChange } from './orders';
import { earliest, supersedes } from './precedence';
import { BRANCH_1, CUSTOMER_1, CUSTOMER_2, ORG_A, day } from './testing/fixtures';

const at = (iso: string) => new Date(iso);

describe('supersedes', () => {
  it('moves only to strictly newer facts, ranking ties', () => {
    const current = { at: at('2026-10-20T10:00:00Z'), rank: 2 };
    expect(supersedes({ at: at('2026-10-20T10:00:01Z'), rank: 0 }, current)).toBe(true);
    expect(supersedes({ at: at('2026-10-20T09:59:59Z'), rank: 9 }, current)).toBe(false);
    expect(supersedes({ at: at('2026-10-20T10:00:00Z'), rank: 3 }, current)).toBe(true);
    expect(supersedes({ at: at('2026-10-20T10:00:00Z'), rank: 2 }, current)).toBe(false);
    expect(supersedes(current, null)).toBe(true);
    expect(earliest(null, at('2026-01-01T00:00:00Z'))?.toISOString()).toBe(
      '2026-01-01T00:00:00.000Z',
    );
    expect(earliest(at('2026-01-02T00:00:00Z'), at('2026-01-01T00:00:00Z'))?.getUTCDate()).toBe(1);
    expect(earliest(at('2026-01-02T00:00:00Z'), null)?.getUTCDate()).toBe(2);
  });
});

describe('orders', () => {
  const placed: OrderChange = {
    organizationId: ORG_A,
    orderId: 'o-1',
    customerId: CUSTOMER_1,
    status: 'placed',
    at: at('2026-10-20T10:00:00Z'),
    placement: { branchId: BRANCH_1, day: day('2026-10-20'), total: 25_000n, currency: 'INR' },
  };
  const shipped: OrderChange = {
    ...placed,
    status: 'shipped',
    at: at('2026-10-21T10:00:00Z'),
    placement: null,
  };

  it('converges whichever event arrives first', () => {
    const inOrder = applyOrderChange(applyOrderChange(null, placed).next, shipped);
    const reversed = applyOrderChange(applyOrderChange(null, shipped).next, placed);
    expect(inOrder.next).toEqual(reversed.next);
    expect(inOrder.next).toMatchObject({ status: 'shipped', placement: placed.placement });
    expect(reversed.placementLearnt).toBe(true);
    expect(inOrder.placementLearnt).toBe(false);
  });

  it('learns the placement once and ranks equal-time statuses', () => {
    const first = applyOrderChange(null, placed);
    expect(first.placementLearnt).toBe(true);
    expect(applyOrderChange(first.next, placed).placementLearnt).toBe(false);
    const cancelled = applyOrderChange(first.next, {
      ...placed,
      status: 'cancelled',
      placement: null,
    });
    expect(cancelled.next.status).toBe('cancelled');
    expect(isOpenOrder(cancelled.next)).toBe(false);
    expect(isOpenOrder(first.next)).toBe(true);
    expect(
      orderPlacementMeasures({
        branchId: BRANCH_1,
        day: day('2026-10-20'),
        total: 25_000n,
        currency: 'INR',
      }),
    ).toMatchObject({ orderCount: 1, orderValue: 25_000n });
  });
});

describe('claims', () => {
  const submitted: ClaimChange = {
    kind: 'submitted',
    organizationId: ORG_A,
    claimId: 'c-1',
    campaignId: 'camp-1',
    customerId: CUSTOMER_1,
    requiresReview: true,
    at: at('2026-10-20T10:00:00Z'),
  };
  const approved: ClaimChange = {
    ...submitted,
    kind: 'approved',
    requiresReview: null,
    at: at('2026-10-20T12:00:00Z'),
  };

  it('lets a decision win in any order', () => {
    const a = applyClaimChange(applyClaimChange(null, submitted), approved);
    const b = applyClaimChange(applyClaimChange(null, approved), submitted);
    expect(a).toEqual(b);
    expect(a).toMatchObject({
      status: 'approved',
      requiresReview: true,
      submittedAt: submitted.at,
    });
    expect(isAwaitingReview(a)).toBe(false);
    expect(isAwaitingReview(applyClaimChange(null, submitted))).toBe(true);
  });

  it('honours the later of two decisions and maps counters', () => {
    const rejected: ClaimChange = { ...approved, kind: 'rejected', at: at('2026-10-21T00:00:00Z') };
    const state = applyClaimChange(applyClaimChange(null, rejected), approved);
    expect(state.status).toBe('rejected');
    expect(claimCounter('submitted')).toBe('claimsSubmitted');
    expect(claimCounter('approved')).toBe('claimed');
    expect(claimCounter('rejected')).toBe('claimsRejected');
  });
});

describe('draws', () => {
  const scheduled: DrawChange = {
    kind: 'scheduled',
    organizationId: ORG_A,
    drawId: 'd-1',
    campaignId: 'camp-1',
    scheduledAt: at('2026-11-01T12:00:00Z'),
    at: at('2026-10-01T00:00:00Z'),
  };
  const completed: DrawChange = {
    kind: 'completed',
    organizationId: ORG_A,
    drawId: 'd-1',
    campaignId: 'camp-1',
    completedAt: at('2026-11-01T12:05:00Z'),
    entryCount: 40,
    winnerCount: 3,
  };

  it('never reopens a completed draw', () => {
    const late = applyDrawChange(applyDrawChange(null, completed, false), scheduled, false);
    expect(late).toMatchObject({
      status: 'completed',
      scheduledAt: scheduled.scheduledAt,
      winners: 3,
    });
    expect(drawEntries(late)).toBe(40);
    expect(isUpcomingDraw(late, at('2026-10-26T00:00:00Z'))).toBe(false);
  });

  it('keeps the latest reschedule and counts live entries and participants', () => {
    const moved: DrawChange = {
      ...scheduled,
      scheduledAt: at('2026-11-08T12:00:00Z'),
      at: at('2026-10-05T00:00:00Z'),
    };
    let state = applyDrawChange(applyDrawChange(null, moved, false), scheduled, false);
    expect(state.scheduledAt?.toISOString()).toBe('2026-11-08T12:00:00.000Z');
    const entries = (customerId: typeof CUSTOMER_1, n: number): DrawChange => ({
      kind: 'entries',
      organizationId: ORG_A,
      drawId: 'd-1',
      campaignId: 'camp-1',
      customerId,
      entries: n,
    });
    state = applyDrawChange(state, entries(CUSTOMER_1, 2), true);
    state = applyDrawChange(state, entries(CUSTOMER_1, 1), false);
    state = applyDrawChange(state, entries(CUSTOMER_2, 4), true);
    expect(state).toMatchObject({ liveEntries: 7, participants: 2, finalEntries: null });
    expect(drawEntries(state)).toBe(7);
    expect(isUpcomingDraw(state, at('2026-10-26T00:00:00Z'))).toBe(true);
    expect(isUpcomingDraw(state, at('2026-11-09T00:00:00Z'))).toBe(false);
  });
});
