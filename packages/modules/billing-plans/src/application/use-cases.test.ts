import { asId, createActorContext, type ActorContext } from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness, resetIds, testIds } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { createInMemoryBillingPlans } from '../infrastructure/composition';

const ORG = WELL_KNOWN.organizationA;
const ORG_B = WELL_KNOWN.organizationB;

function setup() {
  resetIds();
  const harness = createTestHarness();
  const module = createInMemoryBillingPlans({
    clock: harness.clock,
    ids: testIds,
    publisher: harness.bus,
  });
  harness.subscribe(module.handlers);
  const owner = createActorContext({
    organizationId: ORG,
    actorId: WELL_KNOWN.ownerA,
    permissions: '*',
    correlationId: 'corr-owner',
    clock: harness.clock,
    logger: harness.logger,
  });
  const cashier = createActorContext({
    organizationId: ORG,
    actorId: WELL_KNOWN.ownerB,
    permissions: ['pos.use'],
    clock: harness.clock,
    logger: harness.logger,
  });
  const service = createActorContext({
    permissions: '*',
    clock: harness.clock,
    logger: harness.logger,
  });
  const admin = createActorContext({
    actorId: asId<'UserId'>('aaaaaaaa-0000-4000-8000-00000000ad01'),
    isPlatformAdmin: true,
    clock: harness.clock,
    logger: harness.logger,
  });
  const anonymous = createActorContext({ clock: harness.clock, logger: harness.logger });
  return { harness, module, owner, cashier, service, admin, anonymous };
}

type Setup = ReturnType<typeof setup>;

async function startGrowth(s: Setup, ctx: ActorContext = s.owner) {
  const started = await s.module.startSubscription.execute({ planCode: 'growth' }, ctx);
  if (!started.ok) throw new Error(started.error.toString());
  return started.value;
}

describe('ListPlans and GetSubscription', () => {
  let s: Setup;
  beforeEach(() => {
    s = setup();
  });

  it('lists public plans for anyone and hidden ones only for admins', async () => {
    await s.module.adminUpdatePlan.execute(
      {
        code: 'secret',
        name: 'Secret',
        priceMonth: { amount: '1', currency: 'INR' },
        priceYear: { amount: '1', currency: 'INR' },
        features: [],
        limits: {},
        isPublic: false,
      },
      s.admin,
    );
    const anon = await s.module.listPlans.execute({}, s.anonymous);
    expect(anon.ok && anon.value.map((p) => p.code)).toEqual(['starter', 'growth', 'pro']);
    const hidden = await s.module.listPlans.execute({ includeHidden: true }, s.admin);
    expect(hidden.ok && hidden.value.map((p) => p.code)).toEqual([
      'secret',
      'starter',
      'growth',
      'pro',
    ]);
    const notAdmin = await s.module.listPlans.execute({ includeHidden: true }, s.owner);
    expect(notAdmin.ok && notAdmin.value).toHaveLength(3);
    const bad = await s.module.listPlans.execute(
      { includeHidden: 'yes' as unknown as boolean },
      s.owner,
    );
    expect(!bad.ok && bad.error.code).toBe('VALIDATION_FAILED');
  });

  it('returns the subscription view or SubscriptionNotFound', async () => {
    const missing = await s.module.getSubscription.execute({}, s.owner);
    expect(!missing.ok && missing.error.code).toBe('BILLING_SUBSCRIPTION_NOT_FOUND');
    await startGrowth(s);
    const view = await s.module.getSubscription.execute({}, s.cashier);
    expect(view.ok && view.value.plan.code).toBe('growth');
    expect(view.ok && view.value.effectivePlanCode).toBe('growth');
    expect(view.ok && view.value.scheduledPlan).toBeNull();
    const unauth = await s.module.getSubscription.execute({}, s.anonymous);
    expect(!unauth.ok && unauth.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('StartSubscription', () => {
  let s: Setup;
  beforeEach(() => {
    s = setup();
  });

  it('starts a paid plan with an invoice and publishes SubscriptionChanged', async () => {
    const started = await startGrowth(s);
    expect(started.created).toBe(true);
    expect(started.view.subscription.status).toBe('active');
    expect(started.invoice?.total.amount).toBe('117882');
    expect(started.invoice?.number).toBe('PRV/2026-27/0001');
    const events = s.harness.bus.ofName('SubscriptionChanged');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({
      reason: 'registration',
      toPlanCode: 'growth',
      status: 'active',
    });
    expect(events[0]?.correlationId).toBe('corr-owner');
    expect(events[0]?.actorId).toBe(WELL_KNOWN.ownerA);
    // the module's own SubscriptionChanged handler invalidated the cache
    expect(s.module.entitlements.invalidated).toEqual([ORG]);
  });

  it('starts a trial of a higher tier and rejects invalid trials', async () => {
    const trial = await s.module.startSubscription.execute(
      { planCode: 'starter', trialPlanCode: 'pro' },
      s.owner,
    );
    expect(trial.ok && trial.value.view.subscription).toMatchObject({
      status: 'trialing',
      planCode: 'pro',
      scheduledPlanCode: 'starter',
    });
    expect(trial.ok && trial.value.view.scheduledPlan?.code).toBe('starter');
    expect(trial.ok && trial.value.invoice).toBeNull();
    const t = setup();
    const noTrial = await t.module.startSubscription.execute(
      { planCode: 'starter', trialPlanCode: 'growth' },
      t.owner,
    );
    expect(!noTrial.ok && noTrial.error.code).toBe('BILLING_TRIAL_NOT_AVAILABLE');
    const unknown = await t.module.startSubscription.execute(
      { planCode: 'starter', trialPlanCode: 'nope' },
      t.owner,
    );
    expect(!unknown.ok && unknown.error.code).toBe('BILLING_PLAN_NOT_FOUND');
  });

  it('is idempotent for the same plan, otherwise refuses a live subscription', async () => {
    await startGrowth(s);
    const again = await startGrowth(s);
    expect(again.created).toBe(false);
    expect(again.invoice).toBeNull();
    const other = await s.module.startSubscription.execute({ planCode: 'pro' }, s.owner);
    expect(!other.ok && other.error.code).toBe('BILLING_SUBSCRIPTION_EXISTS');
    expect(s.module.store.invoices.size).toBe(1);
  });

  it('turns an untouched first start into the trial when the handler won the race', async () => {
    // OrganizationCreated handler first (chosen plan, no trial), then the sign-up flow with its trial.
    const handlerFirst = await s.module.startSubscription.execute(
      { planCode: 'growth', organizationId: ORG },
      s.service,
    );
    if (!handlerFirst.ok) throw new Error(handlerFirst.error.toString());
    const first = handlerFirst.value;
    const trial = await s.module.startSubscription.execute(
      { planCode: 'growth', trialPlanCode: 'pro' },
      s.owner,
    );
    expect(trial.ok && trial.value.created).toBe(true);
    expect(trial.ok && trial.value.invoice).toBeNull();
    expect(trial.ok && trial.value.view.subscription).toMatchObject({
      id: first.view.subscription.id,
      status: 'trialing',
      planCode: 'pro',
      scheduledPlanCode: 'growth',
      version: 2,
    });
    // the trial replaces the first period, so the first-period invoice is void
    expect(s.module.store.invoices.get(asId(first.invoice!.id))?.status).toBe('void');
    expect(s.harness.bus.ofName('SubscriptionChanged').at(-1)?.payload).toMatchObject({
      fromPlanCode: 'growth',
      toPlanCode: 'pro',
      status: 'trialing',
    });
    // once touched, the subscription is no longer a first start
    const again = await s.module.startSubscription.execute(
      { planCode: 'growth', trialPlanCode: 'pro' },
      s.owner,
    );
    expect(!again.ok && again.error.code).toBe('BILLING_SUBSCRIPTION_EXISTS');
    const t = setup();
    await t.module.startSubscription.execute(
      { planCode: 'growth', organizationId: ORG },
      t.service,
    );
    await t.module.changePlan.execute({ planCode: 'starter' }, t.owner);
    const touched = await t.module.startSubscription.execute(
      { planCode: 'growth', trialPlanCode: 'pro' },
      t.owner,
    );
    expect(!touched.ok && touched.error.code).toBe('BILLING_SUBSCRIPTION_EXISTS');
    const differentPlan = await t.module.startSubscription.execute(
      { planCode: 'starter', trialPlanCode: 'pro' },
      t.owner,
    );
    expect(!differentPlan.ok && differentPlan.error.code).toBe('BILLING_SUBSCRIPTION_EXISTS');
  });

  it('checks permissions, organization and plan visibility', async () => {
    const cashier = await s.module.startSubscription.execute({ planCode: 'growth' }, s.cashier);
    expect(!cashier.ok && cashier.error.code).toBe('FORBIDDEN');
    const otherOrg = await s.module.startSubscription.execute(
      { planCode: 'growth', organizationId: ORG_B },
      s.owner,
    );
    expect(!otherOrg.ok && otherOrg.error.code).toBe('FORBIDDEN');
    const anon = await s.module.startSubscription.execute({ planCode: 'growth' }, s.anonymous);
    expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
    const missing = await s.module.startSubscription.execute({ planCode: 'nope' }, s.owner);
    expect(!missing.ok && missing.error.code).toBe('BILLING_PLAN_NOT_FOUND');
    await s.module.adminUpdatePlan.execute(
      {
        code: 'hidden',
        name: 'Hidden',
        priceMonth: { amount: '1', currency: 'INR' },
        priceYear: { amount: '1', currency: 'INR' },
        features: [],
        limits: {},
        isPublic: false,
      },
      s.admin,
    );
    const hidden = await s.module.startSubscription.execute({ planCode: 'hidden' }, s.owner);
    expect(!hidden.ok && hidden.error.code).toBe('BILLING_PLAN_NOT_PUBLIC');
    const hiddenTrial = await s.module.startSubscription.execute(
      { planCode: 'starter', trialPlanCode: 'hidden' },
      s.owner,
    );
    expect(!hiddenTrial.ok && hiddenTrial.error.code).toBe('BILLING_PLAN_NOT_PUBLIC');
    const byService = await s.module.startSubscription.execute(
      { planCode: 'hidden', organizationId: ORG_B },
      s.service,
    );
    expect(byService.ok && byService.value.view.subscription.organizationId).toBe(ORG_B);
  });
});

describe('ChangePlan, PreviewPlanChange and CancelSubscription', () => {
  let s: Setup;
  beforeEach(() => {
    s = setup();
  });

  it('upgrades with proration and previews it without writing', async () => {
    await startGrowth(s);
    s.harness.clock.advanceDays(10);
    const preview = await s.module.previewPlanChange.execute({ planCode: 'pro' }, s.cashier);
    expect(preview.ok && preview.value).toMatchObject({
      kind: 'upgrade',
      dueNow: { amount: '157333', currency: 'INR' },
    });
    expect(preview.ok && preview.value.proration?.net.amount).toBe('133333');
    expect(s.module.store.invoices.size).toBe(1);
    const result = await s.module.changePlan.execute({ planCode: 'pro' }, s.owner);
    expect(result.ok && result.value.kind).toBe('upgrade');
    expect(result.ok && result.value.invoice?.amount.amount).toBe('133333');
    expect(result.ok && result.value.subscription.version).toBe(2);
    expect(s.harness.bus.ofName('SubscriptionChanged').at(-1)?.payload.reason).toBe('upgrade');
  });

  it('enforces optimistic concurrency and plan rules', async () => {
    await startGrowth(s);
    const stale = await s.module.changePlan.execute(
      { planCode: 'pro', expectedVersion: 7 },
      s.owner,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const same = await s.module.changePlan.execute({ planCode: 'growth' }, s.owner);
    expect(!same.ok && same.error.code).toBe('BILLING_SAME_PLAN');
    const forbidden = await s.module.changePlan.execute({ planCode: 'pro' }, s.cashier);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const bad = await s.module.changePlan.execute({ planCode: '' }, s.owner);
    expect(!bad.ok && bad.error.code).toBe('VALIDATION_FAILED');
    const scheduled = await s.module.changePlan.execute({ planCode: 'starter' }, s.owner);
    expect(scheduled.ok && scheduled.value.kind).toBe('downgrade_scheduled');
    expect(scheduled.ok && scheduled.value.subscription.scheduledPlanCode).toBe('starter');
    expect(s.harness.bus.ofName('SubscriptionChanged')).toHaveLength(1);
    const immediate = await s.module.changePlan.execute(
      { planCode: 'starter', immediate: true },
      s.owner,
    );
    expect(immediate.ok && immediate.value.kind).toBe('downgrade_immediate');
    expect(immediate.ok && immediate.value.subscription.planCode).toBe('starter');
    const noSub = await s.module.changePlan.execute(
      { planCode: 'pro' },
      { ...s.owner, organizationId: ORG_B },
    );
    expect(!noSub.ok && noSub.error.code).toBe('BILLING_SUBSCRIPTION_NOT_FOUND');
  });

  it('cancels at the period end and the renewal job applies it', async () => {
    await startGrowth(s);
    const cancelled = await s.module.cancelSubscription.execute({}, s.owner);
    expect(cancelled.ok && cancelled.value.cancelAtPeriodEnd).toBe(true);
    const forbidden = await s.module.cancelSubscription.execute({}, s.cashier);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const stale = await s.module.cancelSubscription.execute({ expectedVersion: 1 }, s.owner);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    s.harness.clock.advanceDays(31);
    const report = await s.module.runDueRenewals.execute({}, s.service);
    expect(report.ok && report.value).toMatchObject({
      processed: 1,
      outcomes: { cancelled: 1 },
      failures: [],
    });
    const view = await s.module.getSubscription.execute({}, s.owner);
    expect(view.ok && view.value.subscription.status).toBe('cancelled');
    expect(view.ok && view.value.effectivePlanCode).toBe('starter');
    // trials are a registration offer: re-subscribing never takes one
    const trialAgain = await s.module.startSubscription.execute(
      { planCode: 'starter', trialPlanCode: 'pro' },
      s.owner,
    );
    expect(!trialAgain.ok && trialAgain.error.code).toBe('BILLING_TRIAL_NOT_AVAILABLE');
    const back = await s.module.startSubscription.execute({ planCode: 'starter' }, s.owner);
    expect(back.ok && back.value.view.subscription).toMatchObject({
      status: 'active',
      planCode: 'starter',
    });
  });
});

describe('Renewal job, dunning and platform payments', () => {
  let s: Setup;
  beforeEach(() => {
    s = setup();
  });

  it('renews, converts trials, and reports failures per subscription', async () => {
    await startGrowth(s);
    await s.module.startSubscription.execute(
      { planCode: 'growth', trialPlanCode: 'pro', organizationId: ORG_B },
      s.service,
    );
    const nothing = await s.module.runDueRenewals.execute({ limit: 10 }, s.service);
    expect(nothing.ok && nothing.value.processed).toBe(0);
    s.harness.clock.advanceDays(15);
    const first = await s.module.runDueRenewals.execute({}, s.service);
    expect(first.ok && first.value.outcomes.trial_ended).toBe(1);
    s.harness.clock.advanceDays(16);
    s.module.store.plans.delete('growth');
    const second = await s.module.runDueRenewals.execute({}, s.service);
    expect(second.ok && second.value.failures.map((f) => f.code)).toEqual([
      'BILLING_PLAN_NOT_FOUND',
    ]);
    expect(s.harness.logger.records.some((r) => r.message === 'renewal failed')).toBe(true);
    const denied = await s.module.runDueRenewals.execute({}, s.owner);
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    const single = await s.module.renewSubscription.execute(
      { subscriptionId: '00000000-0000-4000-8000-0000000000ff' },
      s.service,
    );
    expect(!single.ok && single.error.code).toBe('BILLING_SUBSCRIPTION_NOT_FOUND');
  });

  it('marks past due, recovers on payment, and expires after grace', async () => {
    const started = await startGrowth(s);
    const pastDue = await s.module.markPastDue.execute(
      { organizationId: ORG, reason: 'card declined' },
      s.service,
    );
    expect(pastDue.ok && pastDue.value).toMatchObject({
      changed: true,
      subscription: { status: 'past_due' },
    });
    expect(pastDue.ok && pastDue.value.subscription.graceUntil).toBe('2026-04-08T09:00:00.000Z');
    const again = await s.module.markPastDue.execute({ organizationId: ORG }, s.service);
    expect(again.ok && again.value.changed).toBe(false);
    const blocked = await s.module.changePlan.execute({ planCode: 'pro' }, s.owner);
    expect(!blocked.ok && blocked.error.code).toBe('BILLING_SUBSCRIPTION_PAST_DUE');
    const paid = await s.module.recordPlatformPayment.execute(
      {
        organizationId: ORG,
        paymentId: '00000000-0000-4000-8000-0000000000p1'.replace('p', '0'),
        referenceType: 'invoice',
        referenceId: started.invoice!.id,
        amount: started.invoice!.total,
        paidAt: '2026-04-03T00:00:00.000Z',
      },
      s.service,
    );
    expect(paid.ok && paid.value).toMatchObject({
      changed: true,
      subscriptionRecovered: true,
      invoice: { status: 'paid' },
    });
    expect(s.harness.bus.ofName('SubscriptionChanged').at(-1)?.payload.reason).toBe('renewal');
    const view = await s.module.getSubscription.execute({}, s.owner);
    expect(view.ok && view.value.subscription).toMatchObject({
      status: 'active',
      graceUntil: null,
    });
    await s.module.markPastDue.execute({ organizationId: ORG }, s.service);
    s.harness.clock.advanceDays(8);
    const expired = await s.module.runDueRenewals.execute({}, s.service);
    expect(expired.ok && expired.value.outcomes.expired).toBe(1);
    const recovered = await s.module.recoverFromDunning.execute({ organizationId: ORG }, s.service);
    expect(!recovered.ok && recovered.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('settles by subscription reference, is idempotent and rejects short payments', async () => {
    const started = await startGrowth(s);
    const payment = '00000000-0000-4000-8000-00000000a001';
    const bySubscription = await s.module.recordPlatformPayment.execute(
      {
        organizationId: ORG,
        paymentId: payment,
        referenceType: 'subscription',
        referenceId: started.view.subscription.id,
        amount: { amount: '117882', currency: 'INR' },
        paidAt: '2026-04-03T00:00:00.000Z',
      },
      s.service,
    );
    expect(bySubscription.ok && bySubscription.value).toMatchObject({
      changed: true,
      subscriptionRecovered: false,
    });
    const repeat = await s.module.recordPlatformPayment.execute(
      {
        organizationId: ORG,
        paymentId: payment,
        referenceType: 'invoice',
        referenceId: started.invoice!.id,
        amount: { amount: '117882', currency: 'INR' },
        paidAt: '2026-04-03T00:00:00.000Z',
      },
      s.service,
    );
    expect(repeat.ok && repeat.value.changed).toBe(false);
    const other = await s.module.recordPlatformPayment.execute(
      {
        organizationId: ORG,
        paymentId: '00000000-0000-4000-8000-00000000a002',
        referenceType: 'invoice',
        referenceId: started.invoice!.id,
        amount: { amount: '117882', currency: 'INR' },
        paidAt: '2026-04-03T00:00:00.000Z',
      },
      s.service,
    );
    expect(!other.ok && other.error.code).toBe('BILLING_INVOICE_ALREADY_PAID');
    const nothingDue = await s.module.recordPlatformPayment.execute(
      {
        organizationId: ORG,
        paymentId: '00000000-0000-4000-8000-00000000a003',
        referenceType: 'subscription',
        referenceId: started.view.subscription.id,
        amount: { amount: '1', currency: 'INR' },
        paidAt: '2026-04-03T00:00:00.000Z',
      },
      s.service,
    );
    expect(!nothingDue.ok && nothingDue.error.code).toBe('BILLING_INVOICE_NOT_FOUND');
    s.harness.clock.advanceDays(31);
    await s.module.runDueRenewals.execute({}, s.service);
    const invoices = await s.module.listBillingInvoices.execute({}, s.owner);
    expect(invoices.ok && invoices.value.map((i) => i.status)).toEqual(['due', 'paid']);
    const short = await s.module.recordPlatformPayment.execute(
      {
        organizationId: ORG,
        paymentId: '00000000-0000-4000-8000-00000000a004',
        referenceType: 'invoice',
        referenceId: invoices.ok ? invoices.value[0]!.id : '',
        amount: { amount: '100', currency: 'INR' },
        paidAt: '2026-05-03T00:00:00.000Z',
      },
      s.service,
    );
    expect(!short.ok && short.error.code).toBe('BILLING_PAYMENT_AMOUNT_MISMATCH');
    const denied = await s.module.listBillingInvoices.execute({}, s.cashier);
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    const notOperator = await s.module.recordPlatformPayment.execute(
      {
        organizationId: ORG,
        paymentId: payment,
        referenceType: 'invoice',
        referenceId: started.invoice!.id,
        amount: { amount: '1', currency: 'INR' },
        paidAt: '2026-04-03T00:00:00.000Z',
      },
      s.owner,
    );
    expect(!notOperator.ok && notOperator.error.code).toBe('FORBIDDEN');
  });
});

describe('Usage summary, upgrade prompt and limit reports', () => {
  let s: Setup;
  beforeEach(() => {
    s = setup();
  });

  it('reports meters for the effective plan, falling back to starter without a subscription', async () => {
    s.module.usage.set(ORG, 'products', 50);
    s.module.usage.increment(ORG, 'staff');
    const none = await s.module.getUsageSummary.execute({}, s.cashier);
    expect(none.ok && none.value).toMatchObject({
      planCode: 'starter',
      effectivePlanCode: 'starter',
      status: null,
    });
    expect(none.ok && none.value.meters.find((m) => m.key === 'products')).toMatchObject({
      limit: 50,
      used: 50,
      remaining: 0,
      exhausted: true,
    });
    await startGrowth(s);
    const growth = await s.module.getUsageSummary.execute({}, s.cashier);
    expect(growth.ok && growth.value.status).toBe('active');
    expect(growth.ok && growth.value.meters.find((m) => m.key === 'products')).toMatchObject({
      limit: null,
      remaining: null,
    });
    expect(growth.ok && growth.value.meters.find((m) => m.key === 'staff')).toMatchObject({
      limit: 10,
      used: 1,
      percentUsed: 10,
    });
    const anon = await s.module.getUsageSummary.execute({}, s.anonymous);
    expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
  });

  it('recommends the cheapest plan that unlocks the target', async () => {
    const limit = await s.module.getUpgradePrompt.execute(
      { kind: 'limit', limit: 'products', needed: 51 },
      s.cashier,
    );
    expect(limit.ok && limit.value?.recommendedPlan.code).toBe('growth');
    expect(limit.ok && limit.value?.proration).toBeNull();
    await startGrowth(s);
    s.harness.clock.advanceDays(10);
    const feature = await s.module.getUpgradePrompt.execute(
      { kind: 'feature', feature: 'lucky_draws' },
      s.cashier,
    );
    expect(feature.ok && feature.value?.recommendedPlan.code).toBe('pro');
    expect(feature.ok && feature.value?.proration?.net.amount).toBe('133333');
    expect(feature.ok && feature.value?.unlockedFeatures).toContain('lucky_draws');
    const already = await s.module.getUpgradePrompt.execute(
      { kind: 'feature', feature: 'pos' },
      s.cashier,
    );
    expect(already.ok && already.value?.recommendedPlan.code).toBe('pro');
    await s.module.changePlan.execute({ planCode: 'pro' }, s.owner);
    const top = await s.module.getUpgradePrompt.execute(
      { kind: 'feature', feature: 'pos' },
      s.cashier,
    );
    expect(top.ok && top.value).toBeNull();
    const bad = await s.module.getUpgradePrompt.execute(
      { kind: 'limit', limit: 'nope' as 'staff', needed: 1 },
      s.cashier,
    );
    expect(!bad.ok && bad.error.code).toBe('VALIDATION_FAILED');
  });

  it('publishes PlanLimitReached for members', async () => {
    const result = await s.module.reportLimitReached.execute(
      { limitKey: 'products', limit: 50, used: 50 },
      s.cashier,
    );
    expect(result.ok).toBe(true);
    const event = s.harness.bus.ofName('PlanLimitReached')[0];
    expect(event?.payload).toEqual({
      organizationId: ORG,
      limitKey: 'products',
      limit: 50,
      used: 50,
    });
    expect(s.module.limitReporter.reports).toHaveLength(1);
    const anon = await s.module.reportLimitReached.execute(
      { limitKey: 'products', limit: 50, used: 50 },
      s.anonymous,
    );
    expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('Platform admin', () => {
  let s: Setup;
  beforeEach(() => {
    s = setup();
  });

  it('creates and edits plans with optimistic concurrency', async () => {
    const input = {
      code: 'team',
      name: 'Team',
      priceMonth: { amount: '49900', currency: 'INR' },
      priceYear: { amount: '499000', currency: 'INR' },
      features: ['pos' as const],
      limits: { staff: 5, products: null },
    };
    const created = await s.module.adminUpdatePlan.execute(input, s.admin);
    expect(created.ok && created.value).toMatchObject({
      code: 'team',
      version: 1,
      limits: { staff: 5, products: null },
    });
    const dup = await s.module.adminUpdatePlan.execute(input, s.admin);
    expect(!dup.ok && dup.error.code).toBe('BILLING_PLAN_EXISTS');
    const stale = await s.module.adminUpdatePlan.execute({ ...input, expectedVersion: 5 }, s.admin);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const updated = await s.module.adminUpdatePlan.execute(
      { ...input, name: 'Team Plus', expectedVersion: 1 },
      s.admin,
    );
    expect(updated.ok && updated.value).toMatchObject({ name: 'Team Plus', version: 2 });
    const mismatch = await s.module.adminUpdatePlan.execute(
      { ...input, code: 'usd', priceYear: { amount: '1', currency: 'USD' } },
      s.admin,
    );
    expect(!mismatch.ok && mismatch.error.code).toBe('BILLING_INVALID_PLAN');
    const forbidden = await s.module.adminUpdatePlan.execute(input, s.owner);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const invalid = await s.module.adminUpdatePlan.execute({ ...input, code: 'Bad' }, s.admin);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
  });

  it('overrides subscriptions with a reason', async () => {
    await startGrowth(s);
    const result = await s.module.adminOverrideSubscription.execute(
      { organizationId: ORG, planCode: 'pro', reason: 'Partner programme', billingCycle: 'year' },
      s.admin,
    );
    expect(result.ok && result.value).toMatchObject({
      planCode: 'pro',
      billingCycle: 'year',
      overrideReason: 'Partner programme',
      status: 'active',
    });
    expect(s.harness.bus.ofName('SubscriptionChanged').at(-1)?.payload.reason).toBe(
      'admin_override',
    );
    const forbidden = await s.module.adminOverrideSubscription.execute(
      { organizationId: ORG, planCode: 'pro', reason: 'Partner programme' },
      s.owner,
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const missing = await s.module.adminOverrideSubscription.execute(
      { organizationId: ORG_B, planCode: 'pro', reason: 'Partner programme' },
      s.admin,
    );
    expect(!missing.ok && missing.error.code).toBe('BILLING_SUBSCRIPTION_NOT_FOUND');
    const noPlan = await s.module.adminOverrideSubscription.execute(
      { organizationId: ORG, planCode: 'nope', reason: 'Partner programme' },
      s.admin,
    );
    expect(!noPlan.ok && noPlan.error.code).toBe('BILLING_PLAN_NOT_FOUND');
  });
});

describe('authorization helpers', () => {
  it('treats a user-less wildcard context as the service role', async () => {
    const s = setup();
    const ownerWithOrgB = { ...s.owner, organizationId: ORG_B };
    const result = await s.module.startSubscription.execute(
      { planCode: 'starter', organizationId: ORG },
      ownerWithOrgB,
    );
    expect(!result.ok && result.error.code).toBe('FORBIDDEN');
    const noOrg = await s.module.changePlan.execute(
      { planCode: 'pro' },
      { ...s.owner, organizationId: null },
    );
    expect(!noOrg.ok && noOrg.error.code).toBe('FORBIDDEN');
    const operatorDenied = await s.module.markPastDue.execute({ organizationId: ORG }, s.anonymous);
    expect(!operatorDenied.ok && operatorDenied.error.code).toBe('UNAUTHENTICATED');
  });
});
