import { type PlanDto, type UsageMeterDto } from '@pravah/billing-plans';
import { describe, expect, it } from 'vitest';
import { comparedFeatures, meterTone, needsUpgrade, planColumns } from './plan-comparison';

const money = (amount: string) => ({ amount, currency: 'INR' });

const plan = (code: string, month: string, sortOrder: number, extra: Partial<PlanDto> = {}): PlanDto => ({
  code,
  name: code[0]?.toUpperCase() + code.slice(1),
  description: null,
  priceMonth: money(month),
  priceYear: money(String(BigInt(month) * 10n)),
  trialDays: 0,
  features: [],
  limits: {},
  isPublic: true,
  sortOrder,
  version: 1,
  ...extra,
});

const PLANS = [
  plan('pro', '199900', 3, { features: ['lucky_draws', 'accounting.full', 'pos'], limits: { staff: null } }),
  plan('starter', '0', 1, { features: ['coupons'], limits: { staff: 2, products: 50 } }),
  plan('growth', '99900', 2, { features: ['accounting.full', 'pos', 'coupons'], limits: { staff: 10 } }),
];

describe('planColumns', () => {
  it('orders plans and relates each to the current one by price', () => {
    const columns = planColumns(PLANS, 'growth', 'month');
    expect(columns.map((column) => [column.code, column.relation])).toEqual([
      ['starter', 'downgrade'],
      ['growth', 'current'],
      ['pro', 'upgrade'],
    ]);
    expect(columns[2]?.price).toEqual(money('199900'));
  });

  it('uses the yearly price for yearly subscriptions and fills unset limits as unlimited', () => {
    const columns = planColumns(PLANS, 'starter', 'year');
    expect(columns[1]?.price).toEqual(money('999000'));
    expect(columns[0]?.limits).toMatchObject({ staff: 2, products: 50, locations: null });
  });

  it('treats every plan as an upgrade when the current plan is unknown', () => {
    expect(planColumns(PLANS, 'retired', 'month').every((c) => c.relation === 'upgrade')).toBe(true);
  });

  it('lists only features some plan includes, in kernel order', () => {
    expect(comparedFeatures(planColumns(PLANS, 'starter', 'month'))).toEqual([
      'accounting.full',
      'pos',
      'coupons',
      'lucky_draws',
    ]);
  });
});

describe('meters', () => {
  const meter = (used: number, limit: number | null): UsageMeterDto => ({
    key: 'staff',
    limit,
    used,
    remaining: limit === null ? null : Math.max(limit - used, 0),
    percentUsed: limit === null ? null : Math.round((used / limit) * 100),
    exhausted: limit !== null && used >= limit,
  });

  it('warns near the limit and turns red at it', () => {
    expect(meterTone(meter(1, 10))).toBe('primary');
    expect(meterTone(meter(8, 10))).toBe('warning');
    expect(meterTone(meter(10, 10))).toBe('destructive');
    expect(meterTone(meter(500, null))).toBe('primary');
    expect(needsUpgrade(meter(8, 10))).toBe(true);
    expect(needsUpgrade(meter(2, 10))).toBe(false);
  });
});
