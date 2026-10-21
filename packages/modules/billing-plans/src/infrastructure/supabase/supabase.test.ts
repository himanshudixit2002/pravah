import { FixedClock, MemoryLogger, Money, asId, createActorContext } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { SupabaseBillingInvoiceRepository } from './billing-invoice-repository';
import { SupabaseEntitlementService } from './entitlement-service';
import { mapDbError } from './errors';
import { FakeBillingDb, dbError } from './fake-db';
import { SupabasePlanLimitReporter } from './plan-limit-reporter';
import { SupabasePlanRepository, toPlanJson } from './plan-repository';
import {
  PlanRowSchema,
  SubscriptionRowSchema,
  TimestampSchema,
  planFromRow,
  subscriptionFromRow,
} from './rows';
import { SupabaseSubscriptionRepository } from './subscription-repository';
import { SupabaseUsageCounterSource } from './usage-counter-source';
import { createSupabaseBillingPlans } from '../composition';

const ORG = WELL_KNOWN.organizationA;
const SUB_ID = '00000000-0000-4000-8000-0000000000aa';
const INV_ID = '00000000-0000-4000-8000-0000000000bb';

const planRow = {
  code: 'growth',
  name: 'Growth',
  description: null,
  price_month_minor: 99900,
  price_year_minor: '999000',
  currency: 'INR',
  trial_days: 0,
  is_public: true,
  sort_order: 20,
  version: 3,
  plan_features: [
    { feature_key: 'pos', enabled: true },
    { feature_key: 'vouchers', enabled: false },
    { feature_key: 'not_a_feature', enabled: true },
  ],
  plan_limits: [
    { limit_key: 'staff', max_value: 10 },
    { limit_key: 'products', max_value: null },
    { limit_key: 'bogus', max_value: 1 },
  ],
};

const starterRow = {
  ...planRow,
  code: 'starter',
  name: 'Starter',
  price_month_minor: 0,
  price_year_minor: '0',
  sort_order: 10,
  plan_features: [{ feature_key: 'coupons', enabled: true }],
  plan_limits: [
    { limit_key: 'staff', max_value: 2 },
    { limit_key: 'products', max_value: 50 },
  ],
};

const proRow = {
  ...planRow,
  code: 'pro',
  name: 'Pro',
  price_month_minor: 299_900,
  price_year_minor: '2999000',
  trial_days: 14,
  sort_order: 30,
  plan_features: [
    { feature_key: 'pos', enabled: true },
    { feature_key: 'lucky_draws', enabled: true },
  ],
  plan_limits: [{ limit_key: 'staff', max_value: null }],
};

const subscriptionRow = {
  id: SUB_ID,
  organization_id: ORG,
  plan_code: 'growth',
  status: 'active',
  billing_cycle: 'month',
  current_period_start: '2026-04-01T09:00:00.123456+00:00',
  current_period_end: '2026-05-01T09:00:00+00:00',
  trial_ends_at: null,
  scheduled_plan_code: null,
  scheduled_at: null,
  cancel_at_period_end: false,
  grace_until: null,
  override_reason: null,
  version: 2,
  created_at: '2026-04-01T09:00:00+00:00',
  updated_at: '2026-04-01T09:00:00+00:00',
};

const invoiceRow = {
  id: INV_ID,
  organization_id: ORG,
  subscription_id: SUB_ID,
  number: 'PRV/2026-27/0001',
  kind: 'subscription',
  period_start: '2026-04-01T09:00:00+00:00',
  period_end: '2026-05-01T09:00:00+00:00',
  amount_minor: 99900,
  tax_minor: 17982,
  total_minor: 117882,
  currency: 'INR',
  status: 'due',
  due_at: '2026-04-08T09:00:00+00:00',
  paid_at: null,
  payment_id: null,
  pdf_file_id: null,
  created_at: '2026-04-01T09:00:00+00:00',
  version: 1,
};

describe('row schemas and mappers', () => {
  it('parses timestamps with microseconds and rejects garbage', () => {
    expect(TimestampSchema.parse('2026-04-01T09:00:00.123456+00:00').toISOString()).toBe(
      '2026-04-01T09:00:00.123Z',
    );
    expect(TimestampSchema.safeParse('not a date').success).toBe(false);
  });

  it('maps plan rows, dropping disabled and unknown keys', () => {
    const plan = planFromRow(PlanRowSchema.parse(planRow));
    expect(plan.ok && plan.value.features).toEqual(['pos']);
    expect(plan.ok && plan.value.limits).toEqual({ staff: 10, products: null });
    expect(plan.ok && plan.value.priceYear.amount).toBe(999_000n);
    expect(plan.ok && plan.value.version).toBe(3);
    const json = toPlanJson(plan.ok ? plan.value : (null as never), 3);
    expect(json).toMatchObject({
      code: 'growth',
      priceMonthMinor: '99900',
      priceYearMinor: '999000',
      expectedVersion: 3,
      features: ['pos'],
    });
  });

  it('maps subscription rows', () => {
    const props = subscriptionFromRow(SubscriptionRowSchema.parse(subscriptionRow));
    expect(props.currentPeriodStart.toISOString()).toBe('2026-04-01T09:00:00.123Z');
    expect(props).toMatchObject({
      id: SUB_ID,
      organizationId: ORG,
      status: 'active',
      version: 2,
      trialEndsAt: null,
    });
  });
});

describe('mapDbError', () => {
  it('maps leading codes to domain errors and everything else to UNEXPECTED', () => {
    expect(mapDbError(dbError('BILLING_SAME_PLAN: growth')).code).toBe('BILLING_SAME_PLAN');
    expect(mapDbError(dbError('BILLING_SAME_PLAN: growth')).details).toEqual({ message: 'growth' });
    expect(mapDbError(dbError('CONFLICT: expected version 1, found 2')).code).toBe('CONFLICT');
    expect(mapDbError(dbError('FORBIDDEN')).code).toBe('FORBIDDEN');
    expect(
      mapDbError(dbError('INVALID_STATE_TRANSITION: subscription cancelled cannot cancel')).code,
    ).toBe('INVALID_STATE_TRANSITION');
    expect(mapDbError(dbError('UNAUTHENTICATED', '28000')).code).toBe('UNAUTHENTICATED');
    const unexpected = mapDbError(
      dbError('permission denied for function billing_renew_subscription', '42501'),
    );
    expect(unexpected.code).toBe('UNEXPECTED');
    expect(unexpected.details).toMatchObject({ code: '42501' });
    expect(mapDbError(dbError('SOMETHING_ELSE: nope')).code).toBe('UNEXPECTED');
  });
});

describe('SupabasePlanRepository', () => {
  it('selects plans with their features and limits and calls the admin function to save', async () => {
    const db = new FakeBillingDb()
      .on('plans', (call) => ({ data: call.single ? planRow : [planRow], error: null }))
      .on('billing_admin_update_plan', { data: { ...planRow, version: 4 }, error: null });
    const repo = new SupabasePlanRepository(db);
    const found = await repo.findByCode('growth');
    expect(found.ok && found.value?.code).toBe('growth');
    expect(db.calls[0]).toMatchObject({
      kind: 'select',
      name: 'plans',
      filters: [['code', 'growth']],
      single: true,
    });
    const listed = await repo.listPublic();
    expect(listed.ok && listed.value).toHaveLength(1);
    expect(db.calls[1]).toMatchObject({
      filters: [['is_public', true]],
      order: ['sort_order:asc', 'code:asc'],
    });
    const all = await repo.listAll();
    expect(all.ok && db.calls[2]?.filters).toEqual([]);
    const saved = await repo.save(found.ok ? found.value! : (null as never), 3);
    expect(saved.ok && saved.value.version).toBe(4);
    expect(db.calls[3]).toMatchObject({ kind: 'rpc', name: 'billing_admin_update_plan' });
    expect((db.calls[3]?.args.p_plan as { expectedVersion: number }).expectedVersion).toBe(3);
    const missing = await new SupabasePlanRepository(
      new FakeBillingDb().on('plans', { data: null, error: null }),
    ).findByCode('x');
    expect(missing.ok && missing.value).toBeNull();
    const broken = await new SupabasePlanRepository(
      new FakeBillingDb().on('plans', { data: { nope: true }, error: null }),
    ).listAll();
    expect(!broken.ok && broken.error.code).toBe('UNEXPECTED');
    const failing = await new SupabasePlanRepository(
      new FakeBillingDb().on('plans', { data: null, error: dbError('boom') }),
    ).findByCode('x');
    expect(!failing.ok && failing.error.code).toBe('UNEXPECTED');
  });
});

describe('SupabaseSubscriptionRepository', () => {
  it('reads the organization row through billing_subscription, others under RLS, and passes every command to its SQL function', async () => {
    const db = new FakeBillingDb()
      .on('subscriptions', (call) => ({
        data: call.single ? subscriptionRow : [subscriptionRow],
        error: null,
      }))
      .on('billing_subscription', { data: subscriptionRow, error: null })
      .on('billing_due_subscriptions', { data: [subscriptionRow], error: null })
      .on('billing_start_subscription', {
        data: { subscription: subscriptionRow, invoice: invoiceRow },
        error: null,
      })
      .on('billing_change_plan', {
        data: {
          subscription: { ...subscriptionRow, plan_code: 'pro' },
          invoice: invoiceRow,
          kind: 'upgrade',
          proration: {
            totalDays: 30,
            remainingDays: 20,
            creditMinor: 66600,
            chargeMinor: '199933',
            netMinor: 133333,
            currency: 'INR',
          },
          changed: true,
        },
        error: null,
      })
      .on('billing_cancel_subscription', {
        data: { subscription: subscriptionRow, invoice: null, changed: false },
        error: null,
      })
      .on('billing_renew_subscription', {
        data: { subscription: subscriptionRow, invoice: null, kind: 'none', changed: false },
        error: null,
      })
      .on('billing_mark_past_due', {
        data: null,
        error: dbError('INVALID_STATE_TRANSITION: subscription trialing cannot payment_failed'),
      })
      .on('billing_recover_subscription', {
        data: { subscription: subscriptionRow, invoice: null },
        error: null,
      })
      .on('billing_admin_override_subscription', {
        data: { subscription: subscriptionRow, invoice: null },
        error: null,
      });
    const repo = new SupabaseSubscriptionRepository(db);
    const meta = { actorId: null, correlationId: 'corr' };

    const byOrg = await repo.findByOrganization(ORG);
    expect(byOrg.ok && byOrg.value?.planCode).toBe('growth');
    expect(db.calls[0]).toMatchObject({
      kind: 'rpc',
      name: 'billing_subscription',
      args: { p_org: ORG },
    });
    const byId = await repo.findById(asId(SUB_ID));
    expect(byId.ok && byId.value?.id).toBe(SUB_ID);
    expect(db.calls[1]).toMatchObject({
      kind: 'select',
      name: 'subscriptions',
      filters: [['id', SUB_ID]],
      single: true,
    });
    const due = await repo.listDue(new Date('2026-05-02T00:00:00Z'), 50);
    expect(due.ok && due.value).toHaveLength(1);
    expect(db.calls[2]?.args).toEqual({ p_now: '2026-05-02T00:00:00.000Z', p_limit: 50 });

    const started = await repo.start({
      ...meta,
      organizationId: ORG,
      planCode: 'growth',
      trialPlanCode: null,
      billingCycle: 'month',
    });
    expect(started.ok && started.value.invoice?.total.amount).toBe(117_882n);
    expect(started.ok && started.value.changed).toBe(true);
    expect(db.calls[3]?.args).toEqual({
      p_org: ORG,
      p_plan: 'growth',
      p_cycle: 'month',
      p_trial_plan: null,
      p_correlation: 'corr',
    });

    const changed = await repo.changePlan({
      ...meta,
      organizationId: ORG,
      planCode: 'pro',
      immediate: false,
      expectedVersion: 2,
    });
    expect(changed.ok && changed.value.kind).toBe('upgrade');
    expect(changed.ok && changed.value.proration?.net.amount).toBe(133_333n);
    expect(changed.ok && changed.value.proration?.charge.amount).toBe(199_933n);
    expect(changed.ok && changed.value.subscription.planCode).toBe('pro');
    expect(db.calls[4]?.args).toMatchObject({
      p_org: ORG,
      p_plan: 'pro',
      p_immediate: false,
      p_expected_version: 2,
    });

    const cancelled = await repo.cancel({ ...meta, organizationId: ORG, expectedVersion: null });
    expect(cancelled.ok && cancelled.value.changed).toBe(false);
    const renewed = await repo.renew({ ...meta, subscriptionId: asId(SUB_ID) });
    expect(renewed.ok && renewed.value.kind).toBe('none');
    expect(db.calls[6]?.args).toEqual({ p_subscription: SUB_ID, p_correlation: 'corr' });
    const pastDue = await repo.markPastDue({ ...meta, organizationId: ORG, graceDays: 7 });
    expect(!pastDue.ok && pastDue.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(db.calls[7]?.args).toMatchObject({ p_grace_days: 7 });
    const recovered = await repo.recover({ ...meta, organizationId: ORG });
    expect(recovered.ok && recovered.value.changed).toBe(true);
    const overridden = await repo.adminOverride({
      ...meta,
      organizationId: ORG,
      planCode: 'pro',
      reason: 'Partner',
      billingCycle: 'year',
    });
    expect(overridden.ok).toBe(true);
    expect(db.calls[9]?.args).toMatchObject({
      p_plan: 'pro',
      p_reason: 'Partner',
      p_cycle: 'year',
    });
    const none = await new SupabaseSubscriptionRepository(
      new FakeBillingDb().on('billing_subscription', { data: null, error: null }),
    ).findByOrganization(ORG);
    expect(none.ok && none.value).toBeNull();
    const denied = await new SupabaseSubscriptionRepository(
      new FakeBillingDb().on('billing_subscription', {
        data: null,
        error: dbError('FORBIDDEN: members only'),
      }),
    ).findByOrganization(ORG);
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
  });
});

describe('SupabaseBillingInvoiceRepository, usage and limit reporter', () => {
  it('maps invoices and forwards payments and reports', async () => {
    const db = new FakeBillingDb()
      .on('billing_invoices', (call) => ({
        data: call.single ? invoiceRow : [invoiceRow],
        error: null,
      }))
      .on('billing_record_platform_payment', {
        data: {
          invoice: {
            ...invoiceRow,
            status: 'paid',
            paid_at: '2026-04-03T00:00:00+00:00',
            payment_id: '00000000-0000-4000-8000-00000000c001',
          },
          changed: true,
          subscriptionRecovered: true,
        },
        error: null,
      })
      .on('billing_attach_invoice_pdf', {
        data: { ...invoiceRow, pdf_file_id: '00000000-0000-4000-8000-00000000f001' },
        error: null,
      })
      .on('billing_usage', {
        data: { staff: 2, locations: 1, products: 0, invoices_per_month: 0, active_campaigns: 0 },
        error: null,
      })
      .on('billing_report_limit_reached', {
        data: '00000000-0000-4000-8000-00000000e001',
        error: null,
      });
    const invoices = new SupabaseBillingInvoiceRepository(db);
    const found = await invoices.findById(asId(INV_ID));
    expect(found.ok && found.value?.total.amount).toBe(117_882n);
    const listed = await invoices.listByOrganization(ORG, 5);
    expect(listed.ok && listed.value).toHaveLength(1);
    expect(db.calls[1]).toMatchObject({
      filters: [['organization_id', ORG]],
      order: ['created_at:desc', 'number:desc'],
      limit: 5,
    });
    const paid = await invoices.recordPayment({
      organizationId: ORG,
      invoiceId: asId(INV_ID),
      subscriptionId: null,
      paymentId: asId('00000000-0000-4000-8000-00000000c001'),
      amount: Money.of(117_882, 'INR'),
      paidAt: new Date('2026-04-03T00:00:00Z'),
      actorId: null,
      correlationId: 'corr',
    });
    expect(paid.ok && paid.value).toMatchObject({ changed: true, subscriptionRecovered: true });
    expect(paid.ok && paid.value.invoice.status).toBe('paid');
    expect(db.calls[2]?.args).toEqual({
      p_org: ORG,
      p_invoice: INV_ID,
      p_subscription: null,
      p_payment: '00000000-0000-4000-8000-00000000c001',
      p_amount_minor: '117882',
      p_currency: 'INR',
      p_paid_at: '2026-04-03T00:00:00.000Z',
      p_correlation: 'corr',
    });
    const pdf = await invoices.attachPdf(
      asId(INV_ID),
      asId('00000000-0000-4000-8000-00000000f001'),
    );
    expect(pdf.ok && pdf.value.pdfFileId).toBe('00000000-0000-4000-8000-00000000f001');

    const usage = new SupabaseUsageCounterSource(db);
    const counts = await usage.counts(ORG, ['staff', 'locations']);
    expect(counts.ok && counts.value).toEqual({ staff: 2, locations: 1 });
    expect(db.calls[4]?.args).toEqual({ p_org: ORG, p_keys: ['staff', 'locations'] });

    const reporter = new SupabasePlanLimitReporter(db);
    const reported = await reporter.report({
      organizationId: ORG,
      limitKey: 'products',
      limit: 50,
      used: 50,
      actorId: null,
      correlationId: 'corr',
    });
    expect(reported.ok).toBe(true);
    expect(db.calls[5]?.args).toMatchObject({ p_limit_key: 'products', p_limit: 50, p_used: 50 });
  });
});

describe('SupabaseEntitlementService', () => {
  const entitlements = {
    subscriptionId: SUB_ID,
    planCode: 'growth',
    effectivePlanCode: 'growth',
    status: 'active',
    features: ['pos', 'coupons', 'bogus'],
    limits: { staff: 10, products: null, bogus: 1 },
  };

  it('caches per organization for the TTL, counts usage live, and invalidates', async () => {
    const clock = new FixedClock('2026-04-01T09:00:00Z');
    const db = new FakeBillingDb()
      .on('billing_entitlements', { data: entitlements, error: null })
      .on('billing_usage', (call) => ({
        data: { [String((call.args.p_keys as string[])[0])]: 4 },
        error: null,
      }));
    const service = new SupabaseEntitlementService(db, { clock, ttlMs: 60_000 });
    expect(await service.can(ORG, 'pos')).toBe(true);
    expect(await service.can(ORG, 'api_access')).toBe(false);
    expect(await service.can(ORG, 'pos')).toBe(true);
    expect(db.calls.filter((c) => c.name === 'billing_entitlements')).toHaveLength(1);
    expect(service.cached(ORG)?.features).toEqual(['pos', 'coupons']);
    expect(await service.limit(ORG, 'staff')).toMatchObject({ limit: 10, used: 4, remaining: 6 });
    expect(await service.limit(ORG, 'staff')).toMatchObject({ used: 4 });
    expect(db.calls.filter((c) => c.name === 'billing_usage')).toHaveLength(2);
    expect(db.calls.filter((c) => c.name === 'billing_entitlements')).toHaveLength(1);
    clock.advance(60_001);
    expect(service.cached(ORG)).toBeNull();
    await service.can(ORG, 'pos');
    expect(db.calls.filter((c) => c.name === 'billing_entitlements')).toHaveLength(2);
    service.invalidate(ORG);
    await service.can(ORG, 'pos');
    expect(db.calls.filter((c) => c.name === 'billing_entitlements')).toHaveLength(3);
    expect(await service.can(WELL_KNOWN.organizationB, 'pos')).toBe(true);
    expect(db.calls.filter((c) => c.name === 'billing_entitlements')).toHaveLength(4);
  });

  it('treats limits the plan never set as unlimited', async () => {
    // billing_admin_update_plan stores exactly the keys given, so a plan with two plan_limits rows is normal.
    const db = new FakeBillingDb()
      .on('billing_entitlements', {
        data: {
          ...entitlements,
          planCode: 'team',
          effectivePlanCode: 'team',
          limits: { staff: 5 },
        },
        error: null,
      })
      .on('billing_usage', { data: { locations: 3 }, error: null });
    const service = new SupabaseEntitlementService(db);
    expect(await service.limit(ORG, 'locations')).toEqual({
      key: 'locations',
      limit: null,
      used: 3,
      remaining: null,
      percentUsed: null,
      exhausted: false,
    });
    expect(await service.limit(ORG, 'staff')).toMatchObject({ limit: 5, used: 0, remaining: 5 });
    expect(service.cached(ORG)?.limits).toEqual({
      locations: null,
      staff: 5,
      products: null,
      invoices_per_month: null,
      active_campaigns: null,
    });
  });

  it('fails closed when the database fails', async () => {
    const logger = new MemoryLogger();
    const failing = new SupabaseEntitlementService(
      new FakeBillingDb().on('billing_entitlements', {
        data: null,
        error: dbError('FORBIDDEN: members only'),
      }),
      { logger },
    );
    expect(await failing.can(ORG, 'coupons')).toBe(false);
    expect(await failing.limit(ORG, 'staff')).toMatchObject({ limit: 0, remaining: 0 });
    expect(logger.records.some((r) => r.level === 'error')).toBe(true);
    const usageFailing = new SupabaseEntitlementService(
      new FakeBillingDb()
        .on('billing_entitlements', { data: entitlements, error: null })
        .on('billing_usage', { data: null, error: dbError('boom') }),
      { logger },
    );
    expect(await usageFailing.limit(ORG, 'staff')).toMatchObject({ limit: 0, remaining: 0 });
  });
});

describe('createSupabaseBillingPlans', () => {
  it('wires every use case and handler over the Supabase adapters', async () => {
    const db = new FakeBillingDb().on('plans', { data: [planRow], error: null });
    const module = createSupabaseBillingPlans(db, {
      entitlementTtlMs: 1000,
      logger: new MemoryLogger(),
    });
    expect(module.handlers.map((h) => h.name)).toEqual([
      'billing-plans.ensure-subscription',
      'billing-plans.record-platform-payment',
      'billing-plans.start-dunning',
      'billing-plans.invalidate-entitlements',
    ]);
    const clock = new FixedClock();
    const plans = await module.listPlans.execute(
      {},
      {
        organizationId: null,
        actorId: null,
        permissions: new Set(),
        branchIds: null,
        isPlatformAdmin: false,
        correlationId: 'c',
        clock,
        logger: new MemoryLogger(),
      },
    );
    expect(plans.ok && plans.value[0]?.code).toBe('growth');
    expect(createSupabaseBillingPlans(db).entitlements).toBeInstanceOf(SupabaseEntitlementService);
  });

  it('resolves the real plan for members whom RLS hides the subscriptions table from', async () => {
    // A cashier's request-scoped client: the table select answers null, the member function the row.
    const rows = [starterRow, planRow, proRow];
    const db = new FakeBillingDb()
      .on('subscriptions', { data: null, error: null })
      .on('billing_subscription', { data: subscriptionRow, error: null })
      .on('plans', (call) => {
        const code = call.filters.find(([column]) => column === 'code')?.[1];
        return {
          data: call.single ? (rows.find((r) => r.code === code) ?? null) : rows,
          error: null,
        };
      })
      .on('billing_usage', { data: { staff: 4, locations: 1 }, error: null });
    const clock = new FixedClock('2026-04-11T09:00:00Z');
    const module = createSupabaseBillingPlans(db, { clock });
    const cashier = createActorContext({
      organizationId: ORG,
      actorId: WELL_KNOWN.ownerB,
      permissions: ['pos.use'],
      clock,
      logger: new MemoryLogger(),
    });
    const usage = await module.getUsageSummary.execute({}, cashier);
    expect(usage.ok && usage.value).toMatchObject({
      planCode: 'growth',
      effectivePlanCode: 'growth',
      status: 'active',
    });
    expect(usage.ok && usage.value.meters.find((m) => m.key === 'staff')).toMatchObject({
      limit: 10,
      used: 4,
      remaining: 6,
    });
    const view = await module.getSubscription.execute({}, cashier);
    expect(view.ok && view.value.plan.code).toBe('growth');
    expect(view.ok && view.value.subscription.id).toBe(SUB_ID);
    const prompt = await module.getUpgradePrompt.execute(
      { kind: 'feature', feature: 'lucky_draws' },
      cashier,
    );
    expect(prompt.ok && prompt.value?.recommendedPlan.code).toBe('pro');
    expect(prompt.ok && prompt.value?.currentPlanCode).toBe('growth');
    expect(prompt.ok && prompt.value?.proration?.net.amount).toBe('133333');
    const preview = await module.previewPlanChange.execute({ planCode: 'pro' }, cashier);
    expect(preview.ok && preview.value.kind).toBe('upgrade');
    expect(db.calls.filter((c) => c.kind === 'select' && c.name === 'subscriptions')).toHaveLength(
      0,
    );
    expect(db.calls.filter((c) => c.name === 'billing_subscription').length).toBeGreaterThan(0);
  });
});
