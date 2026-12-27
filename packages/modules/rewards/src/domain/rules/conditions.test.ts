import { describe, expect, it } from 'vitest';
import {
  BRANCH,
  CATEGORY,
  OTHER_BRANCH,
  OTHER_PRODUCT,
  PRODUCT,
  SEGMENT,
  context,
  customerFacts,
  facts,
  inr,
  line,
  type FactsOverrides,
} from '../fixtures';
import { defaultRegistries } from './defaults';
import { Params } from './params';
import { type EvaluationContext } from './types';

function check(node: Record<string, unknown>, overrides: FactsOverrides = {}, ctx: Partial<EvaluationContext> = {}) {
  const type = typeof node.type === 'string' ? node.type : '';
  const strategy = defaultRegistries().conditions.get(type);
  if (!strategy) throw new Error(`no strategy ${type}`);
  return strategy.evaluate(new Params(node), facts(overrides), context(ctx));
}

const passed = (node: Record<string, unknown>, o: FactsOverrides = {}, c: Partial<EvaluationContext> = {}) =>
  check(node, o, c).passed;

describe('purchase conditions', () => {
  it('invoice_total compares the bill with half-open and closed bounds', () => {
    expect(passed({ type: 'invoice_total', gte: '100000' })).toBe(true);
    expect(passed({ type: 'invoice_total', gt: '100000' })).toBe(false);
    expect(passed({ type: 'invoice_total', gte: '50000', lt: '100000' })).toBe(false);
    expect(passed({ type: 'invoice_total', lte: '100000' })).toBe(true);
    const outcome = check({ type: 'invoice_total', gte: '200000' });
    expect(outcome.reason.key).toBe('condition.invoice_total.failed');
    expect(outcome.reason.text).toBe('Bill total ₹1,000 is not at least ₹2,000');
    expect(passed({ type: 'invoice_total', gte: '1' }, { total: inr(5).subtract(inr(5)) })).toBe(false);
  });

  it('invoice_total refuses a purchase in another currency', () => {
    const usd = check({ type: 'invoice_total', gte: '1' }, {}, { currency: 'USD' });
    expect(usd).toMatchObject({ passed: false, reason: { key: 'condition.currency_mismatch' } });
  });

  it('items_purchased matches products, categories, quantities and the all mode', () => {
    const lines = [line({ quantityScaled: 2000n }), line({ productId: OTHER_PRODUCT, categoryId: null, quantityScaled: 500n })];
    expect(passed({ type: 'items_purchased', productIds: [PRODUCT] }, { lines })).toBe(true);
    expect(passed({ type: 'items_purchased', productIds: [PRODUCT], minQuantity: '3' }, { lines })).toBe(false);
    expect(passed({ type: 'items_purchased', productIds: [PRODUCT, OTHER_PRODUCT], minQuantity: '2.5' }, { lines })).toBe(true);
    expect(passed({ type: 'items_purchased', categoryIds: [CATEGORY], minQuantity: '2' }, { lines })).toBe(true);
    expect(
      passed({ type: 'items_purchased', productIds: [PRODUCT, OTHER_PRODUCT], minQuantity: '1', match: 'all' }, { lines }),
    ).toBe(false);
    expect(
      passed({ type: 'items_purchased', productIds: [PRODUCT, OTHER_PRODUCT], minQuantity: '0.5', match: 'all' }, { lines }),
    ).toBe(true);
  });

  it('items_total sums the spend on matching lines', () => {
    const lines = [line({ total: inr(300) }), line({ productId: OTHER_PRODUCT, categoryId: null, total: inr(900) })];
    expect(passed({ type: 'items_total', productIds: [PRODUCT], gte: '30000' }, { lines })).toBe(true);
    expect(passed({ type: 'items_total', productIds: [PRODUCT], gte: '30001' }, { lines })).toBe(false);
    expect(passed({ type: 'items_total', gte: '120000' }, { lines })).toBe(true);
  });

  it('payment_method and branch', () => {
    expect(passed({ type: 'payment_method', methods: ['card', 'upi'] })).toBe(true);
    expect(passed({ type: 'payment_method', methods: ['cash'] })).toBe(false);
    expect(passed({ type: 'payment_method', methods: ['upi'] }, { paymentMethods: [] })).toBe(false);
    expect(passed({ type: 'branch', branchIds: [BRANCH] })).toBe(true);
    expect(passed({ type: 'branch', branchIds: [OTHER_BRANCH] })).toBe(false);
    expect(passed({ type: 'branch', branchIds: [BRANCH] }, { branchId: null })).toBe(false);
  });
});

describe('calendar conditions (campaign timezone)', () => {
  // NOW is Wednesday 1 April 2026, 14:30 IST.
  it('day_of_week reads the local weekday', () => {
    expect(passed({ type: 'day_of_week', days: [3] })).toBe(true);
    expect(passed({ type: 'day_of_week', days: [6, 7] })).toBe(false);
    // 23:00 UTC on Tuesday is already Wednesday in IST.
    expect(passed({ type: 'day_of_week', days: [3] }, { occurredAt: new Date('2026-03-31T23:00:00Z') })).toBe(true);
    expect(passed({ type: 'day_of_week', days: [3] }, { occurredAt: new Date('2026-03-31T23:00:00Z') }, { timezone: 'UTC' })).toBe(
      false,
    );
  });

  it('time_of_day handles plain and overnight windows', () => {
    expect(passed({ type: 'time_of_day', from: '14:00', to: '15:00' })).toBe(true);
    expect(passed({ type: 'time_of_day', from: '15:00', to: '16:00' })).toBe(false);
    expect(passed({ type: 'time_of_day', from: '22:00', to: '15:00' })).toBe(true);
    expect(passed({ type: 'time_of_day', from: '22:00', to: '14:30' })).toBe(false);
  });

  it('date_range is inclusive on both ends', () => {
    expect(passed({ type: 'date_range', from: '2026-04-01', to: '2026-04-01' })).toBe(true);
    expect(passed({ type: 'date_range', from: '2026-03-25', to: '2026-03-31' })).toBe(false);
  });
});

describe('customer conditions', () => {
  it('fail with an explanation when the customer is unknown', () => {
    const outcome = check({ type: 'first_purchase' }, { customer: null });
    expect(outcome).toMatchObject({ passed: false, reason: { key: 'condition.first_purchase.no_customer' } });
  });

  it('customer_segment matches current membership', () => {
    expect(passed({ type: 'customer_segment', segmentIds: [SEGMENT] })).toBe(false);
    expect(passed({ type: 'customer_segment', segmentIds: [SEGMENT] }, { customer: customerFacts({ segmentIds: [SEGMENT] }) })).toBe(
      true,
    );
  });

  it('visit_count counts this purchase as the next visit and supports every-Nth', () => {
    // three visits before: this is visit 4
    expect(passed({ type: 'visit_count', gte: 4 })).toBe(true);
    expect(passed({ type: 'visit_count', gt: 4 })).toBe(false);
    expect(passed({ type: 'visit_count', every: 2 })).toBe(true);
    expect(passed({ type: 'visit_count', every: 5 })).toBe(false);
    expect(passed({ type: 'visit_count', every: 5 }, { customer: customerFacts({ priorVisitCount: 9 }) })).toBe(true);
    expect(passed({ type: 'visit_count', every: 2, lte: 2 })).toBe(false);
  });

  it('lifetime_spend includes this purchase', () => {
    expect(passed({ type: 'lifetime_spend', gte: '500000' })).toBe(true);
    expect(passed({ type: 'lifetime_spend', gt: '500000' })).toBe(false);
  });

  it('first_purchase and its returning-customer inverse', () => {
    expect(passed({ type: 'first_purchase' })).toBe(false);
    expect(passed({ type: 'first_purchase', value: false })).toBe(true);
    const fresh = customerFacts({ priorVisitCount: 0, priorSpend: inr(0), lastPurchaseAt: null });
    expect(passed({ type: 'first_purchase' }, { customer: fresh })).toBe(true);
  });

  it('days_since_last_purchase measures local days and handles new customers', () => {
    // last purchase 20 March, this one 1 April: 12 days
    expect(passed({ type: 'days_since_last_purchase', gte: 12 })).toBe(true);
    expect(passed({ type: 'days_since_last_purchase', gte: 13 })).toBe(false);
    const fresh = customerFacts({ lastPurchaseAt: null });
    expect(passed({ type: 'days_since_last_purchase', gte: 60 }, { customer: fresh })).toBe(false);
    expect(passed({ type: 'days_since_last_purchase', gte: 60, includeNewCustomers: true }, { customer: fresh })).toBe(true);
  });

  it('birthday matches within the window across the year end and on 29 February', () => {
    const on = (birthday: string, occurredAt: string, withinDays?: number) =>
      passed(
        withinDays === undefined ? { type: 'birthday' } : { type: 'birthday', withinDays },
        { customer: customerFacts({ birthday }), occurredAt: new Date(occurredAt) },
      );
    expect(on('1990-04-01', '2026-04-01T09:00:00Z')).toBe(true);
    expect(on('1990-04-03', '2026-04-01T09:00:00Z')).toBe(false);
    expect(on('1990-04-03', '2026-04-01T09:00:00Z', 2)).toBe(true);
    expect(on('1990-01-02', '2025-12-30T09:00:00Z', 3)).toBe(true);
    expect(on('1992-02-29', '2027-02-28T09:00:00Z')).toBe(true);
    expect(check({ type: 'birthday' }).reason.key).toBe('condition.birthday.unknown');
  });

  it('referral matches the source and role', () => {
    const referral = (role: 'referrer' | 'referred') => ({ kind: 'referral' as const, referralRole: role });
    expect(passed({ type: 'referral' })).toBe(false);
    expect(passed({ type: 'referral' }, { source: referral('referrer') })).toBe(true);
    expect(passed({ type: 'referral', role: 'referred' }, { source: referral('referrer') })).toBe(false);
    expect(passed({ type: 'referral', role: 'referred' }, { source: referral('referred') })).toBe(true);
  });
});

describe('condition descriptions', () => {
  it('every built-in condition describes itself', () => {
    const registries = defaultRegistries();
    const examples: Record<string, Record<string, unknown>> = {
      invoice_total: { gte: '50000', lt: '200000' },
      items_purchased: { productIds: [PRODUCT], minQuantity: '2' },
      items_total: { gte: '10000' },
      payment_method: { methods: ['upi'] },
      branch: { branchIds: [BRANCH] },
      day_of_week: { days: [6, 7] },
      time_of_day: { from: '18:00', to: '22:00' },
      date_range: { from: '2026-10-20', to: '2026-10-25' },
      customer_segment: { segmentIds: [SEGMENT] },
      visit_count: { every: 5 },
      lifetime_spend: { gte: '1000000' },
      first_purchase: {},
      days_since_last_purchase: { gte: 60 },
      birthday: { withinDays: 7 },
      referral: { role: 'referrer' },
    };
    for (const type of registries.conditions.types()) {
      const node = examples[type];
      expect(node, type).toBeDefined();
      const description = registries.conditions.get(type)?.describe(new Params({ type, ...node }));
      expect(description?.text.length, type).toBeGreaterThan(3);
    }
    expect(registries.conditions.get('invoice_total')?.describe(new Params({ gte: '50000', lt: '200000' })).text).toBe(
      'Bill total at least ₹500 and below ₹2,000',
    );
  });
});
