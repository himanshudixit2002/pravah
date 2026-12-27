import { describe, expect, it } from 'vitest';
import { buildPricingTable, type PricingPlanInput } from './pricing';

const inr = (amount: string) => ({ amount, currency: 'INR' });

const plans: PricingPlanInput[] = [
  {
    code: 'pro',
    name: 'Pro',
    description: null,
    priceMonth: inr('299900'),
    priceYear: inr('2999000'),
    trialDays: 14,
    features: ['accounting.basic', 'accounting.full', 'coupons', 'lucky_draws', 'api_access'],
    limits: { locations: null, staff: null },
    isPublic: true,
    sortOrder: 30,
  },
  {
    code: 'starter',
    name: 'Starter',
    description: 'Free forever',
    priceMonth: inr('0'),
    priceYear: inr('0'),
    trialDays: 0,
    features: ['accounting.basic', 'coupons'],
    limits: { locations: 1, staff: 2, products: 50 },
    isPublic: true,
    sortOrder: 10,
  },
  {
    code: 'internal',
    name: 'Internal',
    description: null,
    priceMonth: inr('0'),
    priceYear: inr('0'),
    trialDays: 0,
    features: ['priority_support'],
    limits: {},
    isPublic: false,
    sortOrder: 5,
  },
];

describe('pricing table', () => {
  const table = buildPricingTable(plans);

  it('lists public plans only, in their sort order', () => {
    expect(table.plans.map((plan) => plan.code)).toEqual(['starter', 'pro']);
  });

  it('marks free plans, yearly savings and the highlighted trial plan', () => {
    const [starter, pro] = table.plans;
    expect(starter).toMatchObject({ isFree: true, yearlySavingPercent: null, highlighted: false });
    // ₹2,999 x 12 = ₹35,988 against ₹29,990 a year: 16% saved.
    expect(pro).toMatchObject({ isFree: false, yearlySavingPercent: 16, highlighted: true });
  });

  it('shows a limit as a count, and a missing or null limit as unlimited', () => {
    const locations = table.limits.find((row) => row.limit === 'locations');
    expect(locations?.cells).toEqual([{ kind: 'count', value: 1 }, { kind: 'unlimited' }]);
    const invoices = table.limits.find((row) => row.limit === 'invoices_per_month');
    expect(invoices?.cells).toEqual([{ kind: 'unlimited' }, { kind: 'unlimited' }]);
  });

  it('groups only the features some public plan offers, with one flag per plan', () => {
    expect(table.features.map((section) => section.group)).toEqual(['accounting', 'rewards', 'extras']);
    const rewards = table.features.find((section) => section.group === 'rewards');
    expect(rewards?.rows).toEqual([
      { feature: 'coupons', included: [true, true] },
      { feature: 'lucky_draws', included: [false, true] },
    ]);
    expect(table.features.flatMap((section) => section.rows).some((row) => row.feature === 'priority_support')).toBe(
      false,
    );
  });

  it('handles an empty catalogue', () => {
    expect(buildPricingTable([])).toEqual({
      plans: [],
      features: [],
      limits: expect.arrayContaining([{ limit: 'staff', cells: [] }]),
    });
  });
});
