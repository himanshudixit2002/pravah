import { Money } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BRANCH,
  CATEGORY,
  NOW,
  OTHER_BRANCH,
  OTHER_PRODUCT,
  PRODUCT,
  SEGMENT,
  campaignProps,
  customerFacts,
  facts,
  inr,
  line,
} from '../fixtures';
import { defaultRegistries } from '../rules/defaults';
import { checkCaps, isCapError, rewardCost } from './caps';
import { checkEligibility, evaluateCampaign } from './evaluate-campaign';
import { checkMoment } from './schedule';
import { orderCandidates, resolveStacking, stackingVerdict, type StackingCandidate } from './stacking';

const registries = defaultRegistries();

describe('schedule moments (IST)', () => {
  const schedule = campaignProps().schedule;

  it('checks the window, the active days and the active hours', () => {
    expect(checkMoment(schedule, NOW).active).toBe(true);
    expect(checkMoment(schedule, new Date('2026-02-01T00:00:00Z')).reason.key).toBe('schedule.not_started');
    expect(checkMoment(schedule, new Date('2027-01-01T00:00:00Z')).reason.key).toBe('schedule.ended');
    const weekends = { ...schedule, activeDays: [6, 7] };
    expect(checkMoment(weekends, NOW).reason.key).toBe('schedule.inactive_day');
    const evenings = { ...schedule, activeHours: { from: '18:00', to: '23:00' } };
    expect(checkMoment(evenings, NOW).reason.key).toBe('schedule.inactive_hours');
    const lunch = { ...schedule, activeHours: { from: '12:00', to: '15:00' } };
    expect(checkMoment(lunch, NOW).active).toBe(true);
  });
});

describe('campaign eligibility', () => {
  it('restricts to participating branches and segments', () => {
    const branchOnly = campaignProps({ eligibility: { branchIds: [OTHER_BRANCH], productIds: [], categoryIds: [], segmentIds: [] } });
    expect(checkEligibility(branchOnly, facts()).reasons.map((r) => r.key)).toEqual(['eligibility.branch']);
    expect(checkEligibility(branchOnly, facts({ branchId: OTHER_BRANCH })).eligible).toBe(true);
    const vip = campaignProps({ eligibility: { branchIds: [], productIds: [], categoryIds: [], segmentIds: [SEGMENT] } });
    expect(checkEligibility(vip, facts()).eligible).toBe(false);
    expect(checkEligibility(vip, facts({ customer: customerFacts({ segmentIds: [SEGMENT] }) })).eligible).toBe(true);
    expect(checkEligibility(vip, facts({ customer: null })).eligible).toBe(false);
  });

  it('narrows the purchase to eligible lines and their total', () => {
    const bakery = campaignProps({ eligibility: { branchIds: [], productIds: [], categoryIds: [CATEGORY], segmentIds: [] } });
    const lines = [line({ total: inr(300) }), line({ productId: OTHER_PRODUCT, categoryId: null, total: inr(900) })];
    const outcome = checkEligibility(bakery, facts({ lines }));
    expect(outcome.eligible).toBe(true);
    expect(outcome.facts.purchase.lines).toHaveLength(1);
    expect(outcome.facts.purchase.total.equals(inr(300))).toBe(true);
    const none = checkEligibility(bakery, facts({ lines: [line({ productId: OTHER_PRODUCT, categoryId: null })] }));
    expect(none.reasons.map((r) => r.key)).toEqual(['eligibility.items']);
  });
});

describe('evaluateCampaign', () => {
  it('evaluates an active campaign in its timezone', () => {
    const evaluation = evaluateCampaign(campaignProps(), facts(), NOW, 'post_purchase', registries);
    expect(evaluation.eligible).toBe(true);
    expect(evaluation.rewards.map((r) => r.reward.kind)).toEqual(['voucher']);
    expect(evaluation.result?.trace.timezone).toBe('Asia/Kolkata');
  });

  it('refuses inactive campaigns, out-of-schedule purchases and other currencies with reasons', () => {
    const draft = evaluateCampaign(campaignProps({}, { status: 'draft' }), facts(), NOW, 'post_purchase', registries);
    expect(draft.reasons.map((r) => r.key)).toEqual(['campaign.inactive']);
    const old = evaluateCampaign(campaignProps(), facts({ occurredAt: new Date('2026-01-15T00:00:00Z') }), NOW, 'post_purchase', registries);
    expect(old.reasons.map((r) => r.key)).toEqual(['schedule.not_started']);
    const usd = evaluateCampaign(campaignProps(), facts({ lines: [], total: Money.of(100_000, 'USD') }), NOW, 'post_purchase', registries);
    expect(usd.reasons.map((r) => r.key)).toContain('campaign.currency');
    expect(usd.result).toBeNull();
  });
});

describe('stacking', () => {
  const c = (campaignId: string, stacking: StackingCandidate['stacking'], priority: number): StackingCandidate => ({
    campaignId,
    stacking,
    priority,
  });

  it('orders by priority then id', () => {
    expect(orderCandidates([c('b', 'allow', 1), c('a', 'allow', 1), c('z', 'allow', 9)]).map((x) => x.campaignId)).toEqual(['z', 'a', 'b']);
  });

  it('lets allow campaigns combine and keeps one priority campaign', () => {
    const r = resolveStacking([c('a', 'allow', 1), c('p1', 'priority', 5), c('p2', 'priority', 3), c('b', 'allow', 0)]);
    expect(r.selected.map((x) => x.campaignId)).toEqual(['p1', 'a', 'b']);
    expect(r.skipped.map((s) => [s.candidate.campaignId, s.reason.key])).toEqual([['p2', 'stacking.priority_taken']]);
  });

  it('applies an exclusive campaign alone when it ranks first', () => {
    const r = resolveStacking([c('a', 'allow', 1), c('x', 'exclusive', 10), c('p', 'priority', 5)]);
    expect(r.selected.map((s) => s.campaignId)).toEqual(['x']);
    expect(r.skipped.map((s) => s.reason.key)).toEqual(['stacking.exclusive_selected', 'stacking.exclusive_selected']);
  });

  it('skips an exclusive campaign outranked by others', () => {
    const r = resolveStacking([c('a', 'allow', 10), c('x', 'exclusive', 1)]);
    expect(r.selected.map((s) => s.campaignId)).toEqual(['a']);
    expect(stackingVerdict([c('a', 'allow', 10)], c('x', 'exclusive', 1)).reason.key).toBe('stacking.exclusive_conflict');
  });

  it('is deterministic for any input order (fast-check)', () => {
    const pool = [c('a', 'allow', 1), c('b', 'exclusive', 2), c('c', 'priority', 2), c('d', 'priority', 7), c('e', 'allow', 7)];
    fc.assert(
      fc.property(fc.shuffledSubarray(pool, { minLength: pool.length }), (shuffled) => {
        expect(resolveStacking(shuffled)).toEqual(resolveStacking(pool));
        const selected = resolveStacking(shuffled).selected;
        expect(selected.filter((s) => s.stacking === 'priority').length).toBeLessThanOrEqual(1);
        if (selected.some((s) => s.stacking === 'exclusive')) expect(selected).toHaveLength(1);
      }),
    );
  });
});

describe('caps (same order as rewards_grant)', () => {
  const zero = Money.zero('INR');

  it('costs vouchers and discounts only', () => {
    expect(
      rewardCost(
        [
          { kind: 'voucher', value: inr(100), giftId: null, tierKey: null, validDays: 30, codePrefix: null, codeLength: null },
          { kind: 'voucher', value: null, giftId: 'g', tierKey: null, validDays: 30, codePrefix: null, codeLength: null },
          { kind: 'discount', amount: inr(50), rewardType: 'discount' },
          { kind: 'draw_entries', entries: 5, drawId: null },
          { kind: 'points', points: 100 },
        ],
        'INR',
      ).equals(inr(150)),
    ).toBe(true);
  });

  it('checks budget, issuance cap, per-customer and per-day limits in order', () => {
    const campaign = campaignProps({ budget: inr(200), issuanceCap: 3, perCustomerLimit: 1, perDayLimit: 2 });
    const state = { spent: zero, issuedCount: 0, customerIssued: 0, dayIssued: 0 };
    expect(checkCaps(campaign, state, inr(100))).toBeNull();
    expect(checkCaps(campaign, { ...state, spent: inr(150) }, inr(100))?.code).toBe('CAMPAIGN_BUDGET_EXHAUSTED');
    expect(checkCaps(campaign, { ...state, issuedCount: 3 }, inr(1))?.code).toBe('ISSUANCE_CAP_REACHED');
    expect(checkCaps(campaign, { ...state, customerIssued: 1 }, inr(1))?.code).toBe('PER_CUSTOMER_LIMIT');
    expect(checkCaps(campaign, { ...state, dayIssued: 2 }, inr(1))?.code).toBe('PER_DAY_LIMIT');
    const all = checkCaps(campaign, { spent: inr(200), issuedCount: 3, customerIssued: 1, dayIssued: 2 }, inr(1));
    expect(all?.code).toBe('CAMPAIGN_BUDGET_EXHAUSTED');
    expect(all !== null && isCapError(all)).toBe(true);
    expect(checkCaps(campaignProps(), { spent: inr(1e9), issuedCount: 1e6, customerIssued: 1e6, dayIssued: 1e6 }, inr(1))).toBeNull();
  });

  it('accepts eligible purchases at participating branches only (branch + caps)', () => {
    const campaign = campaignProps({ eligibility: { branchIds: [BRANCH], productIds: [PRODUCT], categoryIds: [], segmentIds: [] } });
    expect(evaluateCampaign(campaign, facts(), NOW, 'post_purchase', registries).eligible).toBe(true);
  });
});
