import { describe, expect, it } from 'vitest';
import { testUuid } from '../../infrastructure/testing/events';
import {
  BRANCH_1,
  OTHER_ORG,
  WORLD_ORG,
  allSucceeded,
  createTestWorld,
} from '../../infrastructure/testing/world';
import { handlerName } from './support';

const CAMPAIGN = testUuid('ca', 1);
const DRAW = testUuid('dr', 1);
const CUSTOMER_1 = testUuid('c0', 1);
const CUSTOMER_2 = testUuid('c0', 2);

describe('campaign funnel', () => {
  it('counts issued, redeemed, expired-like events with cost per branch, once per event', async () => {
    const w = createTestWorld();
    const redeemed = w.events.voucherRedeemed(CAMPAIGN, CUSTOMER_1, {
      invoiceId: testUuid('d1', 9),
    });
    const reports = await w.deliver(
      w.events.campaignActivated(CAMPAIGN),
      w.events.voucherIssued(CAMPAIGN, CUSTOMER_1),
      w.events.voucherIssued(CAMPAIGN, CUSTOMER_2),
      redeemed,
      w.events.voucherRedeemed(CAMPAIGN, CUSTOMER_2, { branchId: null, value: 2_500 }),
    );
    await w.redeliver(redeemed);
    expect(allSucceeded(reports)).toBe(true);
    const funnel = w.db.campaigns.get(CAMPAIGN);
    expect(funnel).toMatchObject({
      name: 'Diwali dhamaka',
      status: 'active',
      rewardCost: 7_500n,
      currency: 'INR',
      byBranch: {
        [BRANCH_1]: { redeemed: 1, rewardCost: 5_000n },
        none: { redeemed: 1, rewardCost: 2_500n },
      },
    });
    expect(funnel?.counters).toMatchObject({ issued: 2, redeemed: 2 });
    expect(w.db.campaignInvoices.get(CAMPAIGN)).toEqual(new Set([testUuid('d1', 9)]));
    expect(w.db.campaignParticipants.get(CAMPAIGN)?.size).toBe(2);
    expect([...w.db.platformDays.values()].reduce((s, d) => s + d.vouchersIssued, 0)).toBe(2);
  });

  it('keeps the ended status when the activation arrives late', async () => {
    const w = createTestWorld();
    await w.deliver(w.events.campaignEnded(CAMPAIGN), w.events.campaignActivated(CAMPAIGN));
    expect(w.db.campaigns.get(CAMPAIGN)).toMatchObject({ status: 'ended', name: 'Diwali dhamaka' });
  });

  it('refuses events that reuse another organization’s campaign id', async () => {
    const w = createTestWorld();
    await w.deliver(w.events.campaignActivated(CAMPAIGN));
    const [report] = await w.deliver(w.otherEvents.voucherIssued(CAMPAIGN, CUSTOMER_1));
    expect(report?.outcomes[0]).toMatchObject({
      status: 'failed',
      errorCode: 'REPORTING_EVENT_INVALID',
    });
    expect(w.db.campaigns.get(CAMPAIGN)?.organizationId).toBe(WORLD_ORG);
    expect(OTHER_ORG).not.toBe(WORLD_ORG);
  });
});

describe('claims', () => {
  it('track the review queue and the funnel claim counters', async () => {
    const w = createTestWorld();
    const claim = testUuid('cl', 1);
    await w.deliver(
      w.events.claimSubmitted(claim, CAMPAIGN, true),
      w.events.claimSubmitted(testUuid('cl', 2), null, true),
    );
    expect([...w.db.claims.values()].filter((c) => c.status === 'submitted')).toHaveLength(2);
    await w.deliver(w.events.claimApproved(claim, CAMPAIGN));
    expect(w.db.claims.get(claim)).toMatchObject({ status: 'approved', requiresReview: true });
    expect(w.db.campaigns.get(CAMPAIGN)?.counters).toMatchObject({
      claimsSubmitted: 1,
      claimed: 1,
    });
  });

  it('let the decision win when it arrives before the submission', async () => {
    const w = createTestWorld();
    const claim = testUuid('cl', 3);
    await w.deliver(
      w.events.claimApproved(claim, CAMPAIGN),
      w.events.claimSubmitted(claim, CAMPAIGN, true),
    );
    expect(w.db.claims.get(claim)?.status).toBe('approved');
  });
});

describe('draws', () => {
  it('count live entries and distinct participants, then the final numbers', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.drawScheduled(DRAW, CAMPAIGN, '2026-11-01T12:00:00.000Z'),
      w.events.rewardGranted(CAMPAIGN, CUSTOMER_1, { drawId: DRAW, entries: 2 }),
      w.events.rewardGranted(CAMPAIGN, CUSTOMER_1, { drawId: DRAW, entries: 1 }),
      w.events.rewardGranted(CAMPAIGN, CUSTOMER_2, { drawId: DRAW, entries: 4 }),
    );
    expect(w.db.draws.get(DRAW)).toMatchObject({
      status: 'scheduled',
      liveEntries: 7,
      participants: 2,
    });
    expect(w.db.campaigns.get(CAMPAIGN)?.counters.rewardsGranted).toBe(3);
    await w.deliver(w.events.drawCompleted(DRAW, CAMPAIGN, 7, 2, 1));
    expect(w.db.draws.get(DRAW)).toMatchObject({
      status: 'completed',
      finalEntries: 7,
      winners: 2,
    });
  });

  it('never reopen a completed draw when the schedule arrives late', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.drawCompleted(DRAW, CAMPAIGN, 3, 1),
      w.events.drawScheduled(DRAW, CAMPAIGN, '2026-11-01T12:00:00.000Z'),
    );
    expect(w.db.draws.get(DRAW)).toMatchObject({
      status: 'completed',
      scheduledAt: new Date('2026-11-01T12:00:00.000Z'),
    });
  });
});

describe('platform and customers', () => {
  it('count signups, new organizations and plan payments per day', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.userRegistered(),
      w.events.userRegistered(),
      w.events.organizationCreated(),
      w.events.paymentCaptured(99_900, 'platform_billing'),
      w.events.paymentRefunded({
        amount: 9_900,
        flow: 'platform_billing',
        referenceType: 'subscription',
        at: '2026-10-21T08:00:00.000Z',
      }),
    );
    const days = [...w.db.platformDays.values()];
    expect(days.reduce((s, d) => s + d.signups, 0)).toBe(2);
    expect(days.reduce((s, d) => s + d.newOrgs, 0)).toBe(1);
    expect(days.reduce((s, d) => s + d.billingRevenue, 0n)).toBe(90_000n);
  });

  it('turn subscriptions into MRR, latest change winning in any order', async () => {
    const w = createTestWorld();
    const growth = w.events.subscriptionChanged('growth', 'active', '2026-10-01T00:00:00.000Z');
    const pro = w.events.subscriptionChanged('pro', 'active', '2026-10-10T00:00:00.000Z');
    await w.deliver(pro, growth);
    expect(w.db.subscriptions.get(WORLD_ORG)).toMatchObject({ planCode: 'pro', mrr: 299_900n });
    expect([...w.db.platformDays.values()].at(-1)?.mrr).toBe(299_900n);
    w.pricing.setCycle(WORLD_ORG, 'year');
    await w.deliver(w.events.subscriptionChanged('growth', 'active', '2026-10-20T00:00:00.000Z'));
    expect(w.db.subscriptions.get(WORLD_ORG)?.mrr).toBe(83_250n);
    await w.deliver(w.events.subscriptionChanged('growth', 'trialing', '2026-10-21T00:00:00.000Z'));
    expect(w.db.subscriptions.get(WORLD_ORG)?.mrr).toBe(0n);
  });

  it('keep the earliest creation time of a customer', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.customerCreated(CUSTOMER_1, '2026-10-05T10:00:00.000Z'),
      w.events.customerCreated(CUSTOMER_1, '2026-10-01T10:00:00.000Z'),
    );
    expect([...w.db.customers.values()]).toEqual([
      expect.objectContaining({
        createdDay: '2026-10-01',
        createdAt: new Date('2026-10-01T10:00:00.000Z'),
      }),
    ]);
  });

  it('subscribes one uniquely named handler per consumed event', () => {
    const w = createTestWorld();
    const names = w.module.handlers.map((h) => h.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain(handlerName('InvoiceIssued'));
    expect(w.module.handlers).toHaveLength(33);
  });
});
