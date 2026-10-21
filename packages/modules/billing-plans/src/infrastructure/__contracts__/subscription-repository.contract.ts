import { type FixedClock, type OrganizationId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type SubscriptionRepository } from '../../domain/ports';

export interface SubscriptionRepositoryFixture {
  readonly repository: SubscriptionRepository;
  readonly clock: FixedClock;
  readonly organizationId: OrganizationId;
  readonly otherOrganizationId: OrganizationId;
}

const meta = { actorId: null, correlationId: 'contract' };

/** Every SubscriptionRepository adapter runs the same lifecycle with the same outcomes. */
export const subscriptionRepositoryContract: ContractSuite<SubscriptionRepositoryFixture> = (
  factory,
) => {
  it('starts, finds, changes, cancels and renews a subscription', async () => {
    const { repository, clock, organizationId } = await factory();
    expect((await repository.findByOrganization(organizationId)).ok).toBe(true);
    const started = await repository.start({
      ...meta,
      organizationId,
      planCode: 'growth',
      trialPlanCode: null,
      billingCycle: 'month',
    });
    expect(started.ok && started.value.subscription.status).toBe('active');
    expect(started.ok && started.value.invoice?.amount.amount).toBe(99_900n);
    expect(started.ok && started.value.changed).toBe(true);
    const id = started.ok ? started.value.subscription.id : ('' as never);
    const byId = await repository.findById(id);
    expect(byId.ok && byId.value?.organizationId).toBe(organizationId);
    const again = await repository.start({
      ...meta,
      organizationId,
      planCode: 'pro',
      trialPlanCode: null,
      billingCycle: 'month',
    });
    expect(!again.ok && again.error.code).toBe('BILLING_SUBSCRIPTION_EXISTS');

    clock.advanceDays(10);
    const stale = await repository.changePlan({
      ...meta,
      organizationId,
      planCode: 'pro',
      immediate: false,
      expectedVersion: 99,
    });
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const upgraded = await repository.changePlan({
      ...meta,
      organizationId,
      planCode: 'pro',
      immediate: false,
      expectedVersion: 1,
    });
    expect(upgraded.ok && upgraded.value.kind).toBe('upgrade');
    expect(upgraded.ok && upgraded.value.proration?.net.amount).toBe(133_333n);
    expect(upgraded.ok && upgraded.value.invoice?.kind).toBe('proration');
    expect(upgraded.ok && upgraded.value.subscription.version).toBe(2);
    const scheduled = await repository.changePlan({
      ...meta,
      organizationId,
      planCode: 'growth',
      immediate: false,
      expectedVersion: null,
    });
    expect(scheduled.ok && scheduled.value.kind).toBe('downgrade_scheduled');

    const due = await repository.listDue(clock.now(), 10);
    expect(due.ok && due.value).toHaveLength(0);
    clock.advanceDays(21);
    const dueNow = await repository.listDue(clock.now(), 10);
    expect(dueNow.ok && dueNow.value.map((s) => s.id)).toEqual([id]);
    const renewed = await repository.renew({ ...meta, subscriptionId: id });
    expect(renewed.ok && renewed.value.kind).toBe('downgraded');
    expect(renewed.ok && renewed.value.subscription.planCode).toBe('growth');
    expect(renewed.ok && renewed.value.invoice?.amount.amount).toBe(99_900n);
    const idle = await repository.renew({ ...meta, subscriptionId: id });
    expect(idle.ok && idle.value).toMatchObject({ kind: 'none', changed: false });

    const cancelled = await repository.cancel({ ...meta, organizationId, expectedVersion: null });
    expect(cancelled.ok && cancelled.value.subscription.cancelAtPeriodEnd).toBe(true);
    const noop = await repository.cancel({ ...meta, organizationId, expectedVersion: null });
    expect(noop.ok && noop.value.changed).toBe(false);
  });

  it('runs dunning and admin overrides, and reports missing subscriptions', async () => {
    const { repository, clock, organizationId, otherOrganizationId } = await factory();
    const missing = await repository.markPastDue({
      ...meta,
      organizationId: otherOrganizationId,
      graceDays: 7,
    });
    expect(!missing.ok && missing.error.code).toBe('BILLING_SUBSCRIPTION_NOT_FOUND');
    await repository.start({
      ...meta,
      organizationId,
      planCode: 'starter',
      trialPlanCode: 'pro',
      billingCycle: 'month',
    });
    const trialing = await repository.markPastDue({ ...meta, organizationId, graceDays: 7 });
    expect(!trialing.ok && trialing.error.code).toBe('INVALID_STATE_TRANSITION');
    clock.advanceDays(14);
    const trial = await repository.findByOrganization(organizationId);
    if (!trial.ok || trial.value === null) throw new Error('expected a trial subscription');
    const ended = await repository.renew({ ...meta, subscriptionId: trial.value.id });
    expect(ended.ok && ended.value.kind).toBe('trial_ended');
    const pastDue = await repository.markPastDue({ ...meta, organizationId, graceDays: 7 });
    expect(pastDue.ok && pastDue.value.subscription.status).toBe('past_due');
    const recovered = await repository.recover({ ...meta, organizationId });
    expect(recovered.ok && recovered.value).toMatchObject({ changed: true });
    expect(recovered.ok && recovered.value.subscription.status).toBe('active');
    const overridden = await repository.adminOverride({
      ...meta,
      organizationId,
      planCode: 'pro',
      reason: 'Partner programme',
      billingCycle: 'year',
    });
    expect(overridden.ok && overridden.value.subscription.snapshot()).toMatchObject({
      planCode: 'pro',
      billingCycle: 'year',
      overrideReason: 'Partner programme',
    });
    const noPlan = await repository.adminOverride({
      ...meta,
      organizationId,
      planCode: 'nope',
      reason: 'Partner programme',
      billingCycle: null,
    });
    expect(!noPlan.ok && noPlan.error.code).toBe('BILLING_PLAN_NOT_FOUND');
    const unknown = await repository.renew({
      ...meta,
      subscriptionId: '00000000-0000-4000-8000-0000000000ee' as never,
    });
    expect(!unknown.ok && unknown.error.code).toBe('BILLING_SUBSCRIPTION_NOT_FOUND');
  });
};
