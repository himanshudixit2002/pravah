import { describe, expect, it } from 'vitest';
import {
  FUNNEL_COUNTERS,
  NO_BRANCH_KEY,
  applyCampaignChange,
  campaignChange,
  classifyParticipants,
  funnelStages,
  redemptionRateBasisPoints,
  roiBasisPoints,
  type CampaignChange,
  type CampaignState,
} from './campaigns';
import { BRANCH_1, CUSTOMER_1, CUSTOMER_2, ORG_A } from './testing/fixtures';

const at = (iso: string) => new Date(iso);
const base = { organizationId: ORG_A, campaignId: 'camp-1' };

const activated = campaignChange(
  { ...base, at: at('2026-10-01T00:00:00Z') },
  {
    status: {
      status: 'active',
      details: {
        name: 'Diwali',
        templateKey: 'festival',
        startsAt: at('2026-10-01T00:00:00Z'),
        endsAt: null,
      },
    },
    increments: {},
  },
);
const ended = campaignChange(
  { ...base, at: at('2026-11-05T00:00:00Z') },
  { status: { status: 'ended', details: null } },
);
const redeemed = (key: string): CampaignChange =>
  campaignChange(
    { ...base, at: at('2026-10-10T00:00:00Z') },
    {
      increments: { redeemed: 1 },
      rewardCost: 5_000n,
      currency: 'INR',
      branch: { key, performance: { redeemed: 1, rewardCost: 5_000n } },
    },
  );

describe('applyCampaignChange', () => {
  it('adds counters and branch performance commutatively', () => {
    const changes = [
      activated,
      redeemed(BRANCH_1),
      redeemed(NO_BRANCH_KEY),
      redeemed(BRANCH_1),
      ended,
    ];
    const fold = (list: readonly CampaignChange[]) =>
      list.reduce<CampaignState | null>(
        (state, change) => applyCampaignChange(state, change),
        null,
      );
    const forward = fold(changes);
    const backward = fold([...changes].reverse());
    expect(forward).toEqual(backward);
    expect(forward).toMatchObject({
      name: 'Diwali',
      status: 'ended',
      rewardCost: 15_000n,
      currency: 'INR',
      byBranch: {
        [BRANCH_1]: { redeemed: 2, rewardCost: 10_000n },
        none: { redeemed: 1, rewardCost: 5_000n },
      },
    });
    expect(forward?.counters.redeemed).toBe(3);
  });

  it('keeps the details of the first activation when an older end arrives later', () => {
    const state = applyCampaignChange(applyCampaignChange(null, ended), activated);
    expect(state).toMatchObject({ status: 'ended', name: 'Diwali', templateKey: 'festival' });
  });

  it('defaults every part of a change', () => {
    const change = campaignChange({ ...base, at: at('2026-10-01T00:00:00Z') }, {});
    expect(change).toMatchObject({
      status: null,
      increments: {},
      rewardCost: 0n,
      branch: null,
      invoiceId: null,
    });
    expect(FUNNEL_COUNTERS).toContain('couponRedemptions');
  });
});

describe('campaign analytics math', () => {
  it('computes redemption rate and ROI with zero guards', () => {
    const state = applyCampaignChange(
      null,
      campaignChange(
        { ...base, at: at('2026-10-01T00:00:00Z') },
        { increments: { issued: 8, redeemed: 3 } },
      ),
    );
    expect(redemptionRateBasisPoints(state)).toBe(3_750n);
    expect(redemptionRateBasisPoints(applyCampaignChange(null, activated))).toBeNull();
    expect(roiBasisPoints(60_000n, 15_000n)).toBe(30_000n);
    expect(roiBasisPoints(10_000n, 15_000n)).toBe(-3_333n);
    expect(roiBasisPoints(10_000n, 0n)).toBeNull();
    expect(funnelStages(state.counters)).toEqual([
      { stage: 'issued', count: 8 },
      { stage: 'claimed', count: 0 },
      { stage: 'redeemed', count: 3 },
    ]);
  });

  it('classifies participants by when their customer record was created', () => {
    const created = new Map([[CUSTOMER_1, at('2026-10-05T00:00:00Z')]]);
    const since = at('2026-10-01T00:00:00Z');
    expect(
      classifyParticipants([CUSTOMER_1, CUSTOMER_2], (id) => created.get(id) ?? null, since),
    ).toEqual({
      newCustomers: 1,
      returningCustomers: 1,
    });
    expect(classifyParticipants([CUSTOMER_1], (id) => created.get(id) ?? null, null)).toEqual({
      newCustomers: 0,
      returningCustomers: 1,
    });
  });
});
