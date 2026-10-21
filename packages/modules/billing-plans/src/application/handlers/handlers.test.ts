import {
  OrganizationCreated,
  PaymentCaptured,
  PaymentFailed,
  SubscriptionChanged,
} from '@pravah/events';
import { asId, createActorContext } from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness, resetIds, testIds } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createInMemoryBillingPlans,
  type InMemoryBillingPlans,
} from '../../infrastructure/composition';

const ORG = WELL_KNOWN.organizationA;

let harness: ReturnType<typeof createTestHarness>;
let module: InMemoryBillingPlans;

beforeEach(() => {
  resetIds();
  harness = createTestHarness();
  module = createInMemoryBillingPlans({
    clock: harness.clock,
    ids: testIds,
    publisher: harness.bus,
  });
  harness.subscribe(module.handlers);
});

const meta = () => ({
  id: testIds.next(),
  occurredAt: harness.clock.now(),
  organizationId: ORG,
  correlationId: 'corr-evt',
});

function organizationCreated(planCode: string) {
  return OrganizationCreated.create(
    {
      organizationId: ORG,
      name: 'Chai Point',
      slug: 'chai-point',
      planCode,
      ownerUserId: WELL_KNOWN.ownerA,
      categoryKeys: [],
    },
    meta(),
  );
}

function payment(
  flow: 'platform_billing' | 'business_collection',
  referenceType: 'invoice' | 'subscription' | 'order',
  referenceId: string,
  amount: string,
) {
  return PaymentCaptured.create(
    {
      organizationId: ORG,
      paymentId: testIds.next(),
      provider: 'mock',
      providerPaymentId: 'pay_1',
      flow,
      referenceType,
      referenceId,
      customerId: null,
      amount: { amount, currency: 'INR' },
      fee: null,
      tax: null,
      method: 'upi',
      capturedAt: harness.clock.now().toISOString(),
    },
    meta(),
  );
}

function failure(flow: 'platform_billing' | 'business_collection') {
  return PaymentFailed.create(
    {
      organizationId: ORG,
      paymentId: testIds.next(),
      flow,
      referenceType: 'subscription',
      referenceId: testIds.next(),
      reason: 'card declined',
      failedAt: harness.clock.now().toISOString(),
    },
    meta(),
  );
}

function owner() {
  return createActorContext({
    organizationId: ORG,
    actorId: WELL_KNOWN.ownerA,
    permissions: '*',
    clock: harness.clock,
    logger: harness.logger,
  });
}

describe('OrganizationCreated handler', () => {
  it('starts the chosen plan when no subscription exists, once', async () => {
    await harness.bus.publish([organizationCreated('growth')]);
    expect(harness.bus.reports[0]?.allSucceeded).toBe(true);
    const sub = module.store.subscriptionOf(ORG);
    expect(sub).toMatchObject({ planCode: 'growth', status: 'active' });
    const changed = harness.bus.ofName('SubscriptionChanged');
    expect(changed).toHaveLength(1);
    expect(changed[0]?.actorId).toBe(WELL_KNOWN.ownerA);
    expect(changed[0]?.correlationId).toBe('corr-evt');
    await harness.bus.publish([organizationCreated('pro')]);
    expect(module.store.subscriptionOf(ORG)?.planCode).toBe('growth');
    expect(
      harness.bus.reports
        .filter((r) => r.eventName === 'OrganizationCreated')
        .every((r) => r.allSucceeded),
    ).toBe(true);
  });

  it('falls back to the free plan when the event carries an unknown plan', async () => {
    await harness.bus.publish([organizationCreated('legacy')]);
    expect(module.store.subscriptionOf(ORG)?.planCode).toBe('starter');
    expect(
      harness.logger.records.some((r) => r.level === 'warn' && r.message.includes('unknown plan')),
    ).toBe(true);
  });

  it('does not race the sign-up flow: an existing subscription is left alone', async () => {
    const ctx = owner();
    await module.startSubscription.execute({ planCode: 'starter', trialPlanCode: 'pro' }, ctx);
    await harness.bus.publish([organizationCreated('starter')]);
    expect(module.store.subscriptionOf(ORG)).toMatchObject({ status: 'trialing', planCode: 'pro' });
  });

  it('does not race the sign-up flow the other way: the trial still lands after the handler', async () => {
    await harness.bus.publish([organizationCreated('starter')]);
    expect(module.store.subscriptionOf(ORG)).toMatchObject({
      status: 'active',
      planCode: 'starter',
    });
    const trial = await module.startSubscription.execute(
      { planCode: 'starter', trialPlanCode: 'pro' },
      owner(),
    );
    expect(trial.ok && trial.value.created).toBe(true);
    expect(module.store.subscriptionOf(ORG)).toMatchObject({
      status: 'trialing',
      planCode: 'pro',
      scheduledPlanCode: 'starter',
    });
    expect(module.store.subscriptions.size).toBe(1);
    expect(module.store.invoices.size).toBe(0);
  });
});

describe('PaymentFailed and PaymentCaptured handlers', () => {
  it('starts dunning for platform billing only and recovers on capture', async () => {
    const ctx = owner();
    const started = await module.startSubscription.execute({ planCode: 'growth' }, ctx);
    if (!started.ok) throw new Error(started.error.toString());
    await harness.bus.publish([failure('business_collection')]);
    expect(module.store.subscriptionOf(ORG)?.status).toBe('active');
    await harness.bus.publish([failure('platform_billing')]);
    expect(module.store.subscriptionOf(ORG)).toMatchObject({ status: 'past_due' });
    expect(module.store.subscriptionOf(ORG)?.graceUntil?.toISOString()).toBe(
      '2026-04-08T09:00:00.000Z',
    );
    await harness.bus.publish([
      payment('business_collection', 'invoice', started.value.invoice!.id, '117882'),
    ]);
    expect(module.store.invoices.get(asId(started.value.invoice!.id))?.status).toBe('due');
    await harness.bus.publish([
      payment('platform_billing', 'order', started.value.invoice!.id, '117882'),
    ]);
    expect(harness.logger.records.some((r) => r.message.includes('unexpected reference'))).toBe(
      true,
    );
    await harness.bus.publish([
      payment('platform_billing', 'invoice', started.value.invoice!.id, '117882'),
    ]);
    expect(module.store.invoices.get(asId(started.value.invoice!.id))?.status).toBe('paid');
    expect(module.store.subscriptionOf(ORG)?.status).toBe('active');
    expect(harness.bus.reports.every((r) => r.allSucceeded)).toBe(true);
  });

  it('reports a failed dispatch when the payment cannot be applied, and skips dunning when impossible', async () => {
    await harness.bus.publish([payment('platform_billing', 'subscription', testIds.next(), '1')]);
    const report = harness.bus.reports.find((r) => r.eventName === 'PaymentCaptured');
    expect(report?.allSucceeded).toBe(false);
    expect(report?.outcomes[0]?.errorCode).toBe('BILLING_INVOICE_NOT_FOUND');
    await harness.bus.publish([failure('platform_billing')]);
    const failed = harness.bus.reports.find((r) => r.eventName === 'PaymentFailed');
    expect(failed?.allSucceeded).toBe(true);
    expect(harness.logger.records.some((r) => r.message.includes('cannot be dunned'))).toBe(true);
    const ctx = owner();
    await module.startSubscription.execute({ planCode: 'starter', trialPlanCode: 'pro' }, ctx);
    await harness.bus.publish([failure('platform_billing')]);
    expect(module.store.subscriptionOf(ORG)?.status).toBe('trialing');
    expect(
      harness.bus.reports
        .filter((r) => r.eventName === 'PaymentFailed')
        .every((r) => r.allSucceeded),
    ).toBe(true);
  });
});

describe('SubscriptionChanged handler', () => {
  it('invalidates the entitlement cache of the organization', async () => {
    await harness.bus.publish([
      SubscriptionChanged.create(
        {
          organizationId: ORG,
          subscriptionId: testIds.next(),
          fromPlanCode: null,
          toPlanCode: 'pro',
          status: 'active',
          effectiveAt: harness.clock.now().toISOString(),
          trialEndsAt: null,
          reason: 'upgrade',
        },
        meta(),
      ),
    ]);
    expect(module.entitlements.invalidated).toEqual([ORG]);
  });
});
