import { FEATURE_KEYS, Money, unwrapOrThrow } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLAN_CODES, defaultPlans } from './default-plans';
import {
  buildUpgradePrompt,
  effectivePlanCode,
  entitlementsAllow,
  entitlementsOf,
} from './entitlements';
import {
  cheapestPlanUnlocking,
  comparePlans,
  createPlan,
  isFreePlan,
  planHasFeature,
  planLimit,
  planPrice,
  planUnlocks,
  validatePlan,
} from './plan';
import { type SubscriptionProps } from './subscription-props';
import { buildUsageMeter, usageMeters } from './usage-meter';

const plans = defaultPlans();
const byCode = (code: string) => plans.find((p) => p.code === code)!;

describe('default plans', () => {
  it('match the SPEC table', () => {
    const starter = byCode('starter');
    const growth = byCode('growth');
    const pro = byCode('pro');
    expect(starter.limits).toEqual({
      locations: 1,
      staff: 2,
      products: 50,
      invoices_per_month: 100,
      active_campaigns: 1,
    });
    expect(growth.limits).toEqual({
      locations: 3,
      staff: 10,
      products: null,
      invoices_per_month: 2000,
      active_campaigns: 5,
    });
    expect(Object.values(pro.limits).every((v) => v === null)).toBe(true);
    expect(isFreePlan(starter)).toBe(true);
    expect(growth.priceMonth.amount).toBe(99_900n);
    expect(growth.priceYear.amount).toBe(999_000n);
    expect(pro.priceMonth.amount).toBe(299_900n);
    expect(pro.priceYear.amount).toBe(2_999_000n);
    expect(pro.trialDays).toBe(14);
    expect(starter.trialDays).toBe(0);
    expect(planHasFeature(starter, 'coupons')).toBe(true);
    expect(planHasFeature(starter, 'vouchers')).toBe(false);
    expect(planHasFeature(growth, 'pos')).toBe(true);
    expect(planHasFeature(growth, 'lucky_draws')).toBe(false);
    expect(new Set(pro.features).size).toBe(FEATURE_KEYS.length);
    for (const f of growth.features) expect(pro.features).toContain(f);
    for (const f of starter.features) expect(growth.features).toContain(f);
  });

  it('are ordered by price then sort order', () => {
    const sorted = [...plans].sort((a, b) => comparePlans(a, b));
    expect(sorted.map((p) => p.code)).toEqual(['starter', 'growth', 'pro']);
    expect(comparePlans(byCode('growth'), byCode('growth'))).toBe(0);
    expect(planPrice(byCode('pro'), 'year').amount).toBe(2_999_000n);
  });
});

describe('plan validation', () => {
  it('rejects malformed plans with every issue listed', () => {
    const result = validatePlan({
      ...byCode('starter'),
      code: 'Bad Code',
      name: 'x',
      priceMonth: Money.of(-1, 'INR'),
      priceYear: Money.of(0, 'USD'),
      trialDays: 1000,
      sortOrder: 1.5,
      version: 0,
      features: ['coupons', 'coupons', 'nope' as 'coupons'],
      limits: { products: -1, ...({ bogus: 1 } as object) },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('BILLING_INVALID_PLAN');
      const issues = result.error.details.issues as string[];
      expect(issues.join('\n')).toMatch(/code:/);
      expect(issues.join('\n')).toMatch(/name:/);
      expect(issues.join('\n')).toMatch(/price: negative/);
      expect(issues.join('\n')).toMatch(/currencies differ/);
      expect(issues.join('\n')).toMatch(/trialDays/);
      expect(issues.join('\n')).toMatch(/sortOrder/);
      expect(issues.join('\n')).toMatch(/version/);
      expect(issues.join('\n')).toMatch(/unknown key nope/);
      expect(issues.join('\n')).toMatch(/duplicates/);
      expect(issues.join('\n')).toMatch(/limits.products/);
      expect(issues.join('\n')).toMatch(/unknown key bogus/);
    }
  });

  it('creates plans from primitives with defaults and rejects unknown currencies', () => {
    const plan = unwrapOrThrow(
      createPlan({
        code: 'team',
        name: 'Team',
        priceMonthMinor: 100,
        priceYearMinor: 1000n,
        features: ['pos'],
        limits: { staff: 5 },
      }),
    );
    expect(plan).toMatchObject({
      description: null,
      trialDays: 0,
      isPublic: true,
      sortOrder: 0,
      version: 1,
    });
    expect(plan.priceMonth.currency.code).toBe('INR');
    const bad = createPlan({
      code: 'team',
      name: 'Team',
      priceMonthMinor: 1,
      priceYearMinor: 1,
      currency: 'XXX',
      features: [],
      limits: {},
    });
    expect(bad.ok).toBe(false);
  });
});

describe('entitlement targets', () => {
  it('finds the cheapest public plan that unlocks a feature or a limit', () => {
    expect(cheapestPlanUnlocking(plans, { kind: 'feature', feature: 'vouchers' })?.code).toBe(
      'growth',
    );
    expect(cheapestPlanUnlocking(plans, { kind: 'feature', feature: 'lucky_draws' })?.code).toBe(
      'pro',
    );
    expect(
      cheapestPlanUnlocking(plans, { kind: 'limit', limit: 'products', needed: 51 })?.code,
    ).toBe('growth');
    expect(cheapestPlanUnlocking(plans, { kind: 'limit', limit: 'staff', needed: 11 })?.code).toBe(
      'pro',
    );
    expect(cheapestPlanUnlocking(plans, { kind: 'limit', limit: 'staff', needed: 2 })?.code).toBe(
      'starter',
    );
    expect(
      cheapestPlanUnlocking(
        plans,
        { kind: 'feature', feature: 'coupons' },
        { above: byCode('pro') },
      ),
    ).toBeNull();
    const hidden = plans.map((p) => (p.code === 'growth' ? { ...p, isPublic: false } : p));
    expect(cheapestPlanUnlocking(hidden, { kind: 'feature', feature: 'vouchers' })?.code).toBe(
      'pro',
    );
    expect(planUnlocks(byCode('starter'), { kind: 'limit', limit: 'products', needed: 50 })).toBe(
      true,
    );
    expect(planLimit(byCode('pro'), 'products')).toBeNull();
    expect(planLimit({ ...byCode('pro'), limits: {} }, 'products')).toBeNull();
  });

  it('resolves the effective plan under grace and terminal statuses', () => {
    const now = new Date('2026-04-10T00:00:00.000Z');
    const base: SubscriptionProps = {
      id: '00000000-0000-4000-8000-000000000001' as SubscriptionProps['id'],
      organizationId: '00000000-0000-4000-8000-000000000002' as SubscriptionProps['organizationId'],
      planCode: 'growth',
      status: 'active',
      billingCycle: 'month',
      currentPeriodStart: now,
      currentPeriodEnd: now,
      trialEndsAt: null,
      scheduledPlanCode: null,
      scheduledAt: null,
      cancelAtPeriodEnd: false,
      graceUntil: null,
      overrideReason: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    expect(effectivePlanCode(null, now)).toBe(DEFAULT_PLAN_CODES.starter);
    expect(effectivePlanCode(base, now)).toBe('growth');
    expect(effectivePlanCode({ ...base, status: 'trialing', planCode: 'pro' }, now)).toBe('pro');
    expect(
      effectivePlanCode(
        { ...base, status: 'past_due', graceUntil: new Date(now.getTime() + 1) },
        now,
      ),
    ).toBe('growth');
    expect(effectivePlanCode({ ...base, status: 'past_due', graceUntil: now }, now)).toBe(
      'starter',
    );
    expect(effectivePlanCode({ ...base, status: 'past_due', graceUntil: null }, now)).toBe(
      'starter',
    );
    expect(effectivePlanCode({ ...base, status: 'cancelled' }, now)).toBe('starter');
    expect(effectivePlanCode({ ...base, status: 'expired' }, now, 'custom')).toBe('custom');
    const ent = entitlementsOf(byCode('growth'));
    expect(entitlementsAllow(ent, 'pos')).toBe(true);
    expect(entitlementsAllow(ent, 'api_access')).toBe(false);
    expect(ent.limits).toEqual({
      locations: 3,
      staff: 10,
      products: null,
      invoices_per_month: 2000,
      active_campaigns: 5,
    });
  });

  it('builds upgrade prompts with proration and the delta the plan adds', () => {
    const now = new Date('2026-04-11T00:00:00.000Z');
    const subscription: SubscriptionProps = {
      id: '00000000-0000-4000-8000-000000000001' as SubscriptionProps['id'],
      organizationId: '00000000-0000-4000-8000-000000000002' as SubscriptionProps['organizationId'],
      planCode: 'starter',
      status: 'active',
      billingCycle: 'month',
      currentPeriodStart: new Date('2026-04-01T00:00:00.000Z'),
      currentPeriodEnd: new Date('2026-05-01T00:00:00.000Z'),
      trialEndsAt: null,
      scheduledPlanCode: null,
      scheduledAt: null,
      cancelAtPeriodEnd: false,
      graceUntil: null,
      overrideReason: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    const prompt = buildUpgradePrompt({
      plans,
      currentPlan: byCode('starter'),
      subscription,
      target: { kind: 'limit', limit: 'products', needed: 51 },
      now,
    });
    expect(prompt?.recommendedPlan.code).toBe('growth');
    expect(prompt?.proration?.net.amount).toBe(66_600n);
    expect(prompt?.unlockedFeatures).toContain('pos');
    expect(prompt?.unlockedFeatures).not.toContain('coupons');
    expect(prompt?.raisedLimits).toEqual({
      locations: 3,
      staff: 10,
      products: null,
      invoices_per_month: 2000,
      active_campaigns: 5,
    });
    const noLive = buildUpgradePrompt({
      plans,
      currentPlan: byCode('starter'),
      subscription: null,
      target: { kind: 'feature', feature: 'pos' },
      now,
    });
    expect(noLive?.proration).toBeNull();
    expect(noLive?.billingCycle).toBe('month');
    expect(
      buildUpgradePrompt({
        plans,
        currentPlan: byCode('pro'),
        subscription,
        target: { kind: 'feature', feature: 'pos' },
        now,
      }),
    ).toBeNull();
  });
});

describe('usage meters', () => {
  it('computes remaining, percent and exhaustion', () => {
    expect(buildUsageMeter('staff', 10, 4)).toEqual({
      key: 'staff',
      limit: 10,
      used: 4,
      remaining: 6,
      percentUsed: 40,
      exhausted: false,
    });
    expect(buildUsageMeter('staff', 2, 5)).toEqual({
      key: 'staff',
      limit: 2,
      used: 5,
      remaining: 0,
      percentUsed: 100,
      exhausted: true,
    });
    expect(buildUsageMeter('staff', 0, 0)).toMatchObject({ percentUsed: 100, exhausted: true });
    expect(buildUsageMeter('staff', null, -3)).toEqual({
      key: 'staff',
      limit: null,
      used: 0,
      remaining: null,
      percentUsed: null,
      exhausted: false,
    });
    const meters = usageMeters(byCode('starter'), { products: 50, staff: 1 });
    expect(meters.map((m) => m.key)).toEqual([
      'locations',
      'staff',
      'products',
      'invoices_per_month',
      'active_campaigns',
    ]);
    expect(meters.find((m) => m.key === 'products')?.exhausted).toBe(true);
    expect(meters.find((m) => m.key === 'locations')?.used).toBe(0);
  });
});
