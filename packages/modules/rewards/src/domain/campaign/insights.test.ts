import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { CUSTOMER, NOW, OTHER_CUSTOMER, TIERED_RULES, campaignProps, customerFacts, facts, inr } from '../fixtures';
import { defaultRegistries } from '../rules/defaults';
import { checkRuleSet } from '../rules/validate';
import { computeAnalytics } from './analytics';
import { buildPreview } from './preview';
import { simulateCampaign, type SimulatedPurchase } from './simulation';
import { TEMPLATE_KEYS, campaignTemplates, findTemplate } from './templates';

const registries = defaultRegistries();

function purchase(rupees: number, customerId: string | null, day: number): SimulatedPurchase {
  return {
    invoiceId: `inv-${rupees}-${day}-${customerId ?? 'walkin'}`,
    customerId,
    facts: facts({
      lines: [],
      total: inr(rupees),
      occurredAt: new Date(Date.UTC(2026, 2, day, 6, 0)),
      customer: customerId === null ? null : customerFacts({ customerId }),
    }),
  };
}

describe('simulateCampaign', () => {
  it('projects vouchers, cost and expected redemptions with caps applied in order', () => {
    const campaign = campaignProps({ rules: TIERED_RULES, perCustomerLimit: 2 }, { status: 'draft' });
    const result = simulateCampaign(
      {
        campaign,
        purchases: [
          purchase(600, CUSTOMER, 1), // bronze ₹100
          purchase(2500, CUSTOMER, 2), // silver ₹200 + 2 entries
          purchase(6000, CUSTOMER, 3), // gold, but the customer hit the limit of 2
          purchase(6000, OTHER_CUSTOMER, 3), // gold ₹500
          purchase(100, OTHER_CUSTOMER, 4), // nothing
          purchase(800, null, 4), // matches, but only a claim could reward it
        ],
        redemptionRateBasisPoints: 5000,
        now: NOW,
      },
      registries,
    );
    expect(result).toMatchObject({
      purchasesEvaluated: 6,
      purchasesMatched: 5,
      awards: 3,
      vouchers: 3,
      drawEntries: 2,
      expectedRedemptions: 2,
      withoutCustomer: 1,
      cappedBy: { budget: 0, issuanceCap: 0, perCustomer: 1, perDay: 0 },
      byRule: { bronze: 1, silver: 2, gold: 1 },
    });
    expect(result.voucherValue.equals(inr(800))).toBe(true);
    expect(result.projectedCost.equals(inr(800))).toBe(true);
    expect(result.expectedCost.equals(inr(400))).toBe(true);
  });

  it('stops at the budget like the database would', () => {
    const campaign = campaignProps({ budget: inr(250) });
    const result = simulateCampaign(
      { campaign, purchases: [purchase(600, CUSTOMER, 1), purchase(600, CUSTOMER, 2), purchase(600, CUSTOMER, 3)], redemptionRateBasisPoints: 10_000, now: NOW },
      registries,
    );
    expect(result.awards).toBe(2);
    expect(result.cappedBy.budget).toBe(1);
    expect(result.expectedCost.equals(inr(200))).toBe(true);
  });
});

describe('computeAnalytics', () => {
  it('counts the funnel, cost, attributed revenue, ROI and branches', () => {
    const analytics = computeAnalytics({
      campaignId: 'c1',
      currency: 'INR',
      vouchers: [
        { status: 'redeemed', value: inr(100), redeemedBranchId: 'b1', redeemedInvoiceId: 'i1' },
        { status: 'redeemed', value: inr(200), redeemedBranchId: null, redeemedInvoiceId: 'i2' },
        { status: 'issued', value: inr(100), redeemedBranchId: null, redeemedInvoiceId: null },
        { status: 'expired', value: inr(100), redeemedBranchId: null, redeemedInvoiceId: null },
        { status: 'revoked', value: inr(100), redeemedBranchId: null, redeemedInvoiceId: null },
        { status: 'generated', value: inr(100), redeemedBranchId: null, redeemedInvoiceId: null },
      ],
      couponUses: [{ discount: inr(50), invoiceId: 'i1', branchId: 'b1' }],
      approvedClaims: 2,
      awards: [{ newCustomer: true }, { newCustomer: false }, { newCustomer: true }],
      invoiceTotals: new Map([
        ['i1', inr(1000)],
        ['i2', inr(3000)],
      ]),
    });
    expect(analytics).toMatchObject({
      issued: 5,
      claimed: 2,
      redeemed: 3,
      expired: 1,
      revoked: 1,
      redemptionRateBasisPoints: 4000,
      newCustomers: 2,
      returningCustomers: 1,
      awards: 3,
      roiBasisPoints: 104_285,
    });
    expect(analytics.rewardCost.equals(inr(350))).toBe(true);
    expect(analytics.attributedRevenue.equals(inr(4000))).toBe(true);
    expect(analytics.byBranch.map((b) => [b.branchId, b.redeemed, b.rewardCost.amount])).toEqual([
      [null, 1, 20_000n],
      ['b1', 2, 15_000n],
    ]);
    expect(analytics.funnel).toEqual([
      { stage: 'issued', count: 5 },
      { stage: 'claimed', count: 2 },
      { stage: 'redeemed', count: 3 },
    ]);
  });

  it('reports no ROI before anything was spent', () => {
    const empty = computeAnalytics({
      campaignId: 'c',
      currency: 'INR',
      vouchers: [],
      couponUses: [],
      approvedClaims: 0,
      awards: [],
      invoiceTotals: new Map(),
    });
    expect(empty).toMatchObject({ roiBasisPoints: null, redemptionRateBasisPoints: 0, issued: 0 });
    expect(empty.rewardCost.equals(Money.zero('INR'))).toBe(true);
  });
});

describe('templates', () => {
  it('ships the ten templates of the SPEC, all valid', () => {
    expect(campaignTemplates.map((t) => t.key)).toEqual([...TEMPLATE_KEYS]);
    for (const template of campaignTemplates) expect(checkRuleSet(template.rules, registries).issues).toEqual([]);
    expect(findTemplate('tiered_spend')?.rules.rules.map((r) => r.id)).toEqual(['gold', 'silver', 'bronze']);
    expect(findTemplate('nope')).toBeNull();
  });
});

describe('buildPreview', () => {
  it('shows customers the rules in plain words, highest priority first, without internals', () => {
    const preview = buildPreview(campaignProps({ rules: TIERED_RULES, perCustomerLimit: 1 }), registries);
    expect(preview.rules.map((r) => r.ruleId)).toEqual(['gold', 'silver', 'bronze']);
    expect(preview.rules[2]?.condition.text).toBe('Bill total at least ₹500 and below ₹2,000');
    expect(preview.rules[1]?.rewards.map((r) => r.text)).toEqual(['A ₹200 voucher, valid 30 days', '2 draw entries']);
    expect(preview.rules[0]?.rewards[0]?.text).toBe('A ₹500 voucher with a gift, valid 60 days');
    expect(preview).toMatchObject({ perCustomerLimit: 1, restrictedToBranches: false });
    expect(typeof preview.terms).toBe('string');
    expect(Object.keys(preview)).not.toContain('budget');
  });

  it('describes nested groups', () => {
    const preview = buildPreview(
      campaignProps({
        rules: {
          v: 1,
          rules: [
            {
              id: 'r',
              name: 'R',
              priority: 1,
              when: { any: [{ type: 'first_purchase' }, { not: { type: 'payment_method', methods: ['cash'] } }] },
              then: [{ type: 'grant_points', points: 5 }],
            },
          ],
        },
      }),
      registries,
    );
    expect(preview.rules[0]?.condition.text).toBe('First purchase or not Pay with cash');
  });
});
