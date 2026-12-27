import {
  CustomerMerged,
  InvoiceVoided,
  PaymentRefunded,
  ReferralCompleted,
} from '@pravah/events';
import { asId, type CustomerId, type EntitlementService, type UserId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { KIT_ORG, createRewardsTestKit, type RewardsTestKit } from '../infrastructure/test-kit';

const ALICE: CustomerId = asId('e0000000-0000-4000-8000-00000000000a');
const BOB: CustomerId = asId('e0000000-0000-4000-8000-00000000000b');
const ALICE_USER: UserId = asId('f0000000-0000-4000-8000-00000000000a');
const inv = (n: number) => `d0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function publish(kit: RewardsTestKit, event: Parameters<RewardsTestKit['bus']['publish']>[0][number]) {
  await kit.bus.publish([event]);
}

function meta(kit: RewardsTestKit) {
  return { id: kit.deps.ids.next(), occurredAt: kit.clock.now(), organizationId: KIT_ORG };
}

describe('InvoiceIssued → EvaluateInvoiceForRewards', () => {
  it('grants a voucher to the invoice customer with RewardGranted, VoucherIssued and a stored trace', async () => {
    const kit = createRewardsTestKit();
    const campaignId = await kit.activeCampaign();
    await kit.issueInvoice({ id: inv(1), number: 'INV/1', customerId: ALICE, total: 750 });
    const granted = kit.bus.ofName('RewardGranted');
    expect(granted).toHaveLength(1);
    expect(granted[0]?.payload).toMatchObject({ campaignId, customerId: ALICE, sourceType: 'invoice', sourceId: inv(1), rewardType: 'voucher', ruleId: 'spend-500' });
    const issued = kit.bus.ofName('VoucherIssued');
    expect(issued[0]?.payload).toMatchObject({ customerId: ALICE, value: { amount: '10000', currency: 'INR' }, sourceInvoiceId: inv(1), expiresAt: '2026-05-01T09:00:00.000Z' });
    const voucher = [...kit.store.vouchers.values()][0];
    expect(voucher).toMatchObject({ status: 'issued', customerId: ALICE, codeType: 'customer_bound' });
    expect(voucher?.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/);
    const traceId = granted[0]?.payload.traceId ?? '';
    expect(kit.store.traces.get(traceId)?.facts).toMatchObject({ purchase: { total: { amount: '75000' } }, customer: { priorVisitCount: 0 } });
    expect(kit.store.campaigns.get(campaignId)).toMatchObject({ issuedCount: 1 });
    expect(kit.store.campaigns.get(campaignId)?.spent.amount).toBe(10_000n);
  });

  it('records walk-in invoices in the ledger without rewarding anyone', async () => {
    const kit = createRewardsTestKit();
    await kit.activeCampaign();
    await kit.issueInvoice({ id: inv(2), number: 'INV/2', customerId: null, total: 900 });
    expect(kit.bus.ofName('RewardGranted')).toHaveLength(0);
    expect(kit.store.purchases.get(inv(2))).toMatchObject({ customerId: null, status: 'open', paymentMethods: ['upi'] });
  });

  it('never rewards the same purchase twice for a campaign (award key = fingerprint)', async () => {
    const kit = createRewardsTestKit();
    await kit.activeCampaign();
    await kit.issueInvoice({ id: inv(3), number: 'INV/3', customerId: ALICE, total: 600 });
    await kit.issueInvoice({ id: inv(3), number: 'INV/3', customerId: ALICE, total: 600 });
    expect(kit.bus.ofName('RewardGranted')).toHaveLength(1);
    expect(kit.store.grants).toHaveLength(1);
  });

  it('applies the SPEC tiered example: Silver voucher plus 2 draw entries at ₹3,000', async () => {
    const kit = createRewardsTestKit();
    const created = await kit.module.useCases.createCampaign.execute(
      { templateKey: 'tiered_spend', settings: { name: 'Tiers', terms: 'Rules apply', schedule: { startsAt: '2026-03-01T00:00:00.000Z' } } },
      kit.ctx(),
    );
    if (!created.ok) throw new Error('setup');
    await kit.module.useCases.activateCampaign.execute({ campaignId: created.value.id, expectedVersion: 1 }, kit.ctx());
    await kit.issueInvoice({ id: inv(4), number: 'INV/4', customerId: ALICE, total: 3000 });
    expect(kit.bus.ofName('RewardGranted').map((e) => [e.payload.ruleId, e.payload.rewardType, e.payload.drawEntries, e.payload.tierKey])).toEqual([
      ['silver', 'voucher', null, 'silver'],
      ['silver', 'draw_entries', 2, null],
    ]);
  });

  it('first purchase welcome uses the ledger history, not the order handlers ran in', async () => {
    const kit = createRewardsTestKit();
    await kit.activeCampaign({
      perCustomerLimit: 5,
      rules: { v: 1, rules: [{ id: 'welcome', name: 'Welcome', priority: 1, when: { type: 'first_purchase' }, then: [{ type: 'issue_voucher', value: '5000' }] }] },
    });
    await kit.issueInvoice({ id: inv(5), number: 'INV/5', customerId: ALICE, total: 100, issuedAt: new Date('2026-04-01T08:00:00.000Z') });
    await kit.issueInvoice({ id: inv(6), number: 'INV/6', customerId: ALICE, total: 100, issuedAt: new Date('2026-04-01T08:30:00.000Z') });
    expect(kit.bus.ofName('RewardGranted').map((e) => e.payload.sourceId)).toEqual([inv(5)]);
  });
});

describe('caps, limits and stacking', () => {
  it('stops at the issuance cap and the per-customer limit, without failing the handler', async () => {
    const kit = createRewardsTestKit();
    const capped = await kit.activeCampaign({ issuanceCap: 1 });
    await kit.issueInvoice({ id: inv(10), number: 'INV/10', customerId: ALICE, total: 600 });
    await kit.issueInvoice({ id: inv(11), number: 'INV/11', customerId: BOB, total: 600 });
    expect(kit.bus.ofName('RewardGranted').map((e) => e.payload.customerId)).toEqual([ALICE]);
    expect(kit.bus.reports.every((r) => r.allSucceeded)).toBe(true);
    expect(kit.store.campaigns.get(capped)?.issuedCount).toBe(1);
  });

  it('respects the budget and the per-day limit', async () => {
    const kit = createRewardsTestKit();
    await kit.activeCampaign({ budget: { amount: '15000', currency: 'INR' }, perDayLimit: 5 });
    await kit.issueInvoice({ id: inv(12), number: 'INV/12', customerId: ALICE, total: 600 });
    await kit.issueInvoice({ id: inv(13), number: 'INV/13', customerId: BOB, total: 600 });
    expect(kit.bus.ofName('VoucherIssued')).toHaveLength(1);
  });

  it('lets an exclusive campaign win alone and others combine', async () => {
    const kit = createRewardsTestKit();
    const allow = await kit.activeCampaign({ name: 'Allow', priority: 1 });
    const exclusive = await kit.activeCampaign({ name: 'Exclusive', stacking: 'exclusive', priority: 9 });
    await kit.issueInvoice({ id: inv(14), number: 'INV/14', customerId: ALICE, total: 600 });
    expect(kit.bus.ofName('RewardGranted').map((e) => e.payload.campaignId)).toEqual([exclusive]);
    const lowExclusive = createRewardsTestKit();
    const a = await lowExclusive.activeCampaign({ name: 'Allow', priority: 9 });
    await lowExclusive.activeCampaign({ name: 'Exclusive', stacking: 'exclusive', priority: 1 });
    const b = await lowExclusive.activeCampaign({ name: 'Allow 2', priority: 5 });
    await lowExclusive.issueInvoice({ id: inv(15), number: 'INV/15', customerId: ALICE, total: 600 });
    expect(lowExclusive.bus.ofName('RewardGranted').map((e) => e.payload.campaignId)).toEqual([a, b]);
    expect(allow).not.toBe(exclusive);
  });

  it('skips campaigns whose features the plan lost (downgrade)', async () => {
    let vouchersAllowed = true;
    const entitlements: EntitlementService = {
      can: (_o, feature) => Promise.resolve(feature !== 'vouchers' || vouchersAllowed),
      limit: (_o, key) => Promise.resolve({ key, limit: null, used: 0, remaining: null }),
    };
    const kit = createRewardsTestKit({ entitlements });
    await kit.activeCampaign();
    vouchersAllowed = false;
    await kit.issueInvoice({ id: inv(16), number: 'INV/16', customerId: ALICE, total: 600 });
    expect(kit.bus.ofName('RewardGranted')).toHaveLength(0);
  });
});

describe('clawback (InvoiceVoided / PaymentRefunded)', () => {
  it('revokes unredeemed vouchers, releases counters and is idempotent', async () => {
    const kit = createRewardsTestKit();
    const campaignId = await kit.activeCampaign({ perCustomerLimit: 1 });
    await kit.issueInvoice({ id: inv(20), number: 'INV/20', customerId: ALICE, total: 600 });
    const voided = InvoiceVoided.create(
      { organizationId: KIT_ORG, invoiceId: inv(20), customerId: ALICE, reason: 'wrong bill', voidedAt: kit.clock.now().toISOString(), grandTotal: { amount: '60000', currency: 'INR' } },
      meta(kit),
    );
    await publish(kit, voided);
    await publish(kit, InvoiceVoided.create({ ...voided.payload }, meta(kit)));
    expect(kit.bus.ofName('VoucherRevoked').map((e) => e.payload.reason)).toEqual(['invoice_voided']);
    expect(kit.store.campaigns.get(campaignId)).toMatchObject({ issuedCount: 0 });
    expect(kit.store.campaigns.get(campaignId)?.spent.isZero()).toBe(true);
    expect(kit.store.purchases.get(inv(20))?.status).toBe('void');
    await kit.issueInvoice({ id: inv(21), number: 'INV/21', customerId: ALICE, total: 600 });
    expect(kit.bus.ofName('VoucherIssued')).toHaveLength(2);
  });

  it('applies onRefund to consumed rewards: revoke_points emits RewardRevoked, flag raises a risk signal', async () => {
    const kit = createRewardsTestKit();
    await kit.activeCampaign({
      onRefund: 'revoke_points',
      rules: { v: 1, rules: [{ id: 'pts', name: 'Points', priority: 1, when: { type: 'invoice_total', gte: '1' }, then: [{ type: 'grant_points', points: 40 }] }] },
    });
    await kit.issueInvoice({ id: inv(22), number: 'INV/22', customerId: ALICE, total: 600 });
    await publish(
      kit,
      PaymentRefunded.create(
        { organizationId: KIT_ORG, paymentId: inv(90), refundId: inv(91), providerRefundId: null, flow: 'business_collection', referenceType: 'invoice', referenceId: inv(22), customerId: ALICE, amount: { amount: '60000', currency: 'INR' }, isPartial: false, reason: 'returned', refundedAt: kit.clock.now().toISOString() },
        meta(kit),
      ),
    );
    expect(kit.bus.ofName('RewardRevoked')[0]?.payload).toMatchObject({ rewardType: 'points', points: 40, reason: 'refund' });

    const flagged = createRewardsTestKit();
    await flagged.activeCampaign({
      onRefund: 'flag',
      rules: { v: 1, rules: [{ id: 'pts', name: 'Points', priority: 1, when: { type: 'invoice_total', gte: '1' }, then: [{ type: 'grant_points', points: 40 }] }] },
    });
    await flagged.issueInvoice({ id: inv(23), number: 'INV/23', customerId: ALICE, total: 600 });
    const voided = InvoiceVoided.create(
      { organizationId: KIT_ORG, invoiceId: inv(23), customerId: ALICE, reason: 'fraud', voidedAt: flagged.clock.now().toISOString(), grandTotal: { amount: '60000', currency: 'INR' } },
      meta(flagged),
    );
    await publish(flagged, voided);
    expect(flagged.fakes.riskSignals.signals).toMatchObject([{ kind: 'redemption', subjectType: 'reward_grant', source: 'rewards', score: 70 }]);
  });

  it('keeps rewards on a partial refund', async () => {
    const kit = createRewardsTestKit();
    await kit.activeCampaign();
    await kit.issueInvoice({ id: inv(24), number: 'INV/24', customerId: ALICE, total: 600 });
    await publish(
      kit,
      PaymentRefunded.create(
        { organizationId: KIT_ORG, paymentId: inv(92), refundId: inv(93), providerRefundId: null, flow: 'business_collection', referenceType: 'invoice', referenceId: inv(24), customerId: ALICE, amount: { amount: '10000', currency: 'INR' }, isPartial: true, reason: 'one item', refundedAt: kit.clock.now().toISOString() },
        meta(kit),
      ),
    );
    expect(kit.bus.ofName('VoucherRevoked')).toHaveLength(0);
  });
});

describe('CustomerMerged (ADR-0075) and referrals', () => {
  it('folds per-customer counters into the survivor, idempotently', async () => {
    const kit = createRewardsTestKit();
    const campaignId = await kit.activeCampaign({ perCustomerLimit: 2 });
    await kit.issueInvoice({ id: inv(30), number: 'INV/30', customerId: ALICE, total: 600 });
    await kit.issueInvoice({ id: inv(31), number: 'INV/31', customerId: BOB, total: 600 });
    const merged = CustomerMerged.create({ organizationId: KIT_ORG, survivorCustomerId: ALICE, mergedCustomerIds: [BOB] }, meta(kit));
    await publish(kit, merged);
    await publish(kit, CustomerMerged.create({ ...merged.payload }, meta(kit)));
    expect(kit.store.customerCounters.get(`${campaignId}:${ALICE}`)).toBe(2);
    expect(kit.store.customerCounters.has(`${campaignId}:${BOB}`)).toBe(false);
    expect([...kit.store.vouchers.values()].every((v) => v.customerId === ALICE)).toBe(true);
    kit.fakes.customers.merge(BOB, ALICE);
    await kit.issueInvoice({ id: inv(32), number: 'INV/32', customerId: BOB, total: 600 });
    expect(kit.bus.ofName('VoucherIssued')).toHaveLength(2);
  });

  it('rewards both sides of a completed referral once', async () => {
    const kit = createRewardsTestKit();
    const created = await kit.module.useCases.createCampaign.execute(
      { templateKey: 'refer_a_friend', settings: { name: 'Refer', terms: 'T&C', schedule: { startsAt: '2026-03-01T00:00:00.000Z' } } },
      kit.ctx(),
    );
    if (!created.ok) throw new Error('setup');
    await kit.module.useCases.activateCampaign.execute({ campaignId: created.value.id, expectedVersion: 1 }, kit.ctx());
    const referral = ReferralCompleted.create(
      { organizationId: KIT_ORG, referralId: inv(40), referrerCustomerId: ALICE, referredCustomerId: BOB, qualifyingInvoiceId: null },
      meta(kit),
    );
    await publish(kit, referral);
    await publish(kit, ReferralCompleted.create({ ...referral.payload }, meta(kit)));
    expect(kit.bus.ofName('RewardGranted').map((e) => [e.payload.customerId, e.payload.ruleId, e.payload.sourceType])).toEqual([
      [ALICE, 'referrer', 'referral'],
      [BOB, 'referred', 'referral'],
    ]);
  });
});

describe('ExplainReward', () => {
  it('explains a grant to the business and to its customer, and to nobody else', async () => {
    const kit = createRewardsTestKit();
    await kit.activeCampaign();
    kit.linkCustomer(ALICE, ALICE_USER);
    await kit.issueInvoice({ id: inv(50), number: 'INV/50', customerId: ALICE, total: 600 });
    const grantId = kit.store.grants[0]?.id ?? '';
    const business = await kit.module.queries.explainReward.execute({ grantId }, kit.ctx({ permissions: ['campaign.view'] }));
    expect(business.ok && business.value.trace?.summary.map((s) => s.text)).toEqual(['Matched "Spend 500"']);
    const customer = await kit.module.queries.explainReward.execute({ grantId }, kit.customerCtx(ALICE_USER));
    expect(customer.ok && customer.value.grant.ruleId).toBe('spend-500');
    const stranger = await kit.module.queries.explainReward.execute({ grantId }, kit.customerCtx(asId('f0000000-0000-4000-8000-0000000000ff')));
    expect(!stranger.ok && stranger.error.code).toBe('GRANT_NOT_FOUND');
  });
});
