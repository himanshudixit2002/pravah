import { asId, type OrganizationId, type UserId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { type SubscriptionId } from './billing-invoice';
import { defaultPlans } from './default-plans';
import { Subscription, type NewSubscriptionArgs } from './subscription';
import { SUBSCRIPTION_CHANGE_META, subscriptionChangedPayload } from './subscription-change';
import { isUntouchedStart } from './subscription-props';
import { isDue } from './subscription-renewal';
import {
  SUBSCRIPTION_STATUSES,
  SUBSCRIPTION_TRANSITION_EVENTS,
  canTransition,
  isEntitledStatus,
  isSubscriptionStatus,
  isTerminalStatus,
  transition,
} from './subscription-status';

const plans = defaultPlans();
const plan = (code: string) => plans.find((p) => p.code === code)!;
const resolvePlan = (code: string) => plans.find((p) => p.code === code) ?? null;
const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') as OrganizationId;
const SUB = asId<'SubscriptionId'>('00000000-0000-4000-8000-0000000000aa') as SubscriptionId;
const USER = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001') as UserId;
const NOW = new Date('2026-04-01T09:00:00.000Z');

function start(overrides: Partial<NewSubscriptionArgs> = {}) {
  const result = Subscription.start({
    id: SUB,
    organizationId: ORG,
    plan: plan('growth'),
    trialPlan: null,
    billingCycle: 'month',
    now: NOW,
    actorId: USER,
    ...overrides,
  });
  if (!result.ok) throw new Error(result.error.toString());
  return result.value;
}

describe('status machine', () => {
  it('has the documented transitions and nothing else', () => {
    const allowed = new Set([
      'trialing:trial_end',
      'trialing:cancel',
      'active:payment_failed',
      'active:cancel',
      'past_due:payment_recovered',
      'past_due:expire',
      'past_due:cancel',
      'cancelled:reactivate',
      'expired:reactivate',
    ]);
    for (const from of SUBSCRIPTION_STATUSES) {
      for (const event of SUBSCRIPTION_TRANSITION_EVENTS) {
        const ok = allowed.has(`${from}:${event}`);
        expect(canTransition(from, event)).toBe(ok);
        const result = transition(from, event);
        expect(result.ok).toBe(ok);
        if (!result.ok) expect(result.error.code).toBe('INVALID_STATE_TRANSITION');
      }
    }
    expect(transition('trialing', 'trial_end')).toEqual({ ok: true, value: 'active' });
    expect(isTerminalStatus('cancelled')).toBe(true);
    expect(isTerminalStatus('past_due')).toBe(false);
    expect(isEntitledStatus('past_due')).toBe(true);
    expect(isEntitledStatus('expired')).toBe(false);
    expect(isSubscriptionStatus('active')).toBe(true);
    expect(isSubscriptionStatus('nope')).toBe(false);
  });
});

describe('Subscription.start', () => {
  it('starts a paid plan active with a monthly period and an invoice', () => {
    const { subscription, outcome } = start();
    expect(subscription.status).toBe('active');
    expect(subscription.planCode).toBe('growth');
    const snap = subscription.snapshot();
    expect(snap.currentPeriodEnd.toISOString()).toBe('2026-05-01T09:00:00.000Z');
    expect(outcome.invoice).toMatchObject({
      kind: 'subscription',
      subscriptionId: SUB,
      organizationId: ORG,
    });
    expect(outcome.invoice?.amount.amount).toBe(99_900n);
    expect(outcome.invoice?.tax.amount).toBe(17_982n);
    expect(outcome.invoice?.total.amount).toBe(117_882n);
    expect(outcome.invoice?.dueAt.toISOString()).toBe('2026-04-08T09:00:00.000Z');
    const changes = subscription.pullChanges();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      type: 'started',
      reason: 'registration',
      fromPlanCode: null,
      toPlanCode: 'growth',
      notifies: true,
      actorId: USER,
    });
    expect(subscription.pullChanges()).toHaveLength(0);
    expect(subscriptionChangedPayload(snap, changes[0]!)).toEqual({
      organizationId: ORG,
      subscriptionId: SUB,
      fromPlanCode: null,
      toPlanCode: 'growth',
      status: 'active',
      effectiveAt: NOW.toISOString(),
      trialEndsAt: null,
      reason: 'registration',
    });
  });

  it('starts a free plan without an invoice and a yearly plan with a yearly period', () => {
    expect(start({ plan: plan('starter') }).outcome.invoice).toBeNull();
    const yearly = start({ billingCycle: 'year' });
    expect(yearly.subscription.snapshot().currentPeriodEnd.toISOString()).toBe(
      '2027-04-01T09:00:00.000Z',
    );
    expect(yearly.outcome.invoice?.amount.amount).toBe(999_000n);
  });

  it('starts a trial of a higher tier that converts to the chosen plan', () => {
    const { subscription, outcome } = start({ plan: plan('starter'), trialPlan: plan('pro') });
    expect(outcome.invoice).toBeNull();
    const snap = subscription.snapshot();
    expect(snap.status).toBe('trialing');
    expect(snap.planCode).toBe('pro');
    expect(snap.scheduledPlanCode).toBe('starter');
    expect(snap.trialEndsAt?.toISOString()).toBe('2026-04-15T09:00:00.000Z');
    expect(snap.scheduledAt).toEqual(snap.trialEndsAt);
    expect(snap.currentPeriodEnd).toEqual(snap.trialEndsAt);
    expect(subscription.pullChanges()[0]?.type).toBe('trial_started');
  });

  it('rejects trials of plans without trial days or of a lower tier', () => {
    const noTrial = Subscription.start({
      id: SUB,
      organizationId: ORG,
      plan: plan('starter'),
      trialPlan: plan('growth'),
      billingCycle: 'month',
      now: NOW,
      actorId: USER,
    });
    expect(!noTrial.ok && noTrial.error.code).toBe('BILLING_TRIAL_NOT_AVAILABLE');
    const lower = Subscription.start({
      id: SUB,
      organizationId: ORG,
      plan: plan('pro'),
      trialPlan: { ...plan('starter'), trialDays: 7 },
      billingCycle: 'month',
      now: NOW,
      actorId: USER,
    });
    expect(!lower.ok && lower.error.code).toBe('BILLING_TRIAL_PLAN_NOT_HIGHER');
    const equal = Subscription.start({
      id: SUB,
      organizationId: ORG,
      plan: plan('pro'),
      trialPlan: plan('pro'),
      billingCycle: 'month',
      now: NOW,
      actorId: USER,
    });
    expect(equal.ok).toBe(true);
  });

  it('resubscribes only from a terminal status', () => {
    const { subscription } = start();
    expect(
      subscription.resubscribe({
        plan: plan('pro'),
        trialPlan: null,
        billingCycle: 'month',
        now: NOW,
        actorId: USER,
      }).ok,
    ).toBe(false);
    subscription.requestCancellation(NOW, USER);
    const later = new Date('2026-05-01T09:00:00.000Z');
    expect(subscription.renew({ now: later, resolvePlan, actorId: null })).toEqual({
      ok: true,
      value: { kind: 'cancelled', invoice: null },
    });
    expect(subscription.status).toBe('cancelled');
    const again = subscription.resubscribe({
      plan: plan('pro'),
      trialPlan: null,
      billingCycle: 'year',
      now: later,
      actorId: USER,
    });
    expect(again.ok && again.value.invoice?.amount.amount).toBe(2_999_000n);
    expect(subscription.status).toBe('active');
    expect(subscription.billingCycle).toBe('year');
    const types = subscription.pullChanges().map((c) => c.type);
    expect(types).toEqual(['started', 'cancel_scheduled', 'cancelled', 'started']);
  });

  it('never grants a trial on re-subscription', () => {
    const { subscription } = start();
    subscription.requestCancellation(NOW, USER);
    const later = new Date('2026-05-01T09:00:00.000Z');
    subscription.renew({ now: later, resolvePlan, actorId: null });
    expect(subscription.status).toBe('cancelled');
    const trial = subscription.resubscribe({
      plan: plan('starter'),
      trialPlan: plan('pro'),
      billingCycle: 'month',
      now: later,
      actorId: USER,
    });
    expect(!trial.ok && trial.error.code).toBe('BILLING_TRIAL_NOT_AVAILABLE');
    expect(subscription.status).toBe('cancelled');
  });

  it('adopts the requested trial only on an untouched first start of the same plan', () => {
    const { subscription } = start();
    expect(isUntouchedStart(subscription.snapshot())).toBe(true);
    const args = {
      plan: plan('growth'),
      trialPlan: plan('pro'),
      billingCycle: 'month' as const,
      now: NOW,
      actorId: USER,
    };
    const otherPlan = subscription.adoptTrial({ ...args, plan: plan('starter') });
    expect(!otherPlan.ok && otherPlan.error.code).toBe('BILLING_SUBSCRIPTION_EXISTS');
    const noTrial = subscription.adoptTrial({ ...args, trialPlan: null });
    expect(!noTrial.ok && noTrial.error.code).toBe('BILLING_SUBSCRIPTION_EXISTS');
    const adopted = subscription.adoptTrial(args);
    expect(adopted.ok && adopted.value.invoice).toBeNull();
    expect(subscription.snapshot()).toMatchObject({
      status: 'trialing',
      planCode: 'pro',
      scheduledPlanCode: 'growth',
    });
    expect(subscription.pullChanges().map((c) => c.type)).toEqual(['started', 'trial_started']);
    expect(isUntouchedStart(subscription.snapshot())).toBe(false);
    expect(subscription.adoptTrial(args).ok).toBe(false);
    const touched = start().subscription;
    touched.requestCancellation(NOW, USER);
    expect(isUntouchedStart(touched.snapshot())).toBe(false);
    expect(touched.adoptTrial(args).ok).toBe(false);
    const versioned = Subscription.rehydrate({ ...start().subscription.snapshot(), version: 2 });
    expect(versioned.adoptTrial(args).ok).toBe(false);
  });
});

describe('Subscription.changePlan', () => {
  const mid = new Date('2026-04-11T09:00:00.000Z');

  it('upgrades immediately with a prorated invoice', () => {
    const { subscription } = start();
    subscription.pullChanges();
    const result = subscription.changePlan({
      currentPlan: plan('growth'),
      newPlan: plan('pro'),
      immediate: false,
      now: mid,
      actorId: USER,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.kind).toBe('upgrade');
    expect(result.value.proration?.net.amount).toBe(133_333n);
    expect(result.value.invoice).toMatchObject({ kind: 'proration', periodStart: mid });
    expect(result.value.invoice?.amount.amount).toBe(133_333n);
    expect(subscription.planCode).toBe('pro');
    expect(subscription.snapshot().currentPeriodEnd.toISOString()).toBe('2026-05-01T09:00:00.000Z');
    expect(subscription.pullChanges()[0]).toMatchObject({
      type: 'upgraded',
      prorationMinor: 133_333n,
      fromPlanCode: 'growth',
      toPlanCode: 'pro',
    });
  });

  it('issues no invoice when the prorated net is zero', () => {
    const { subscription } = start({ plan: plan('starter') });
    const end = new Date('2026-05-01T09:00:00.000Z');
    const result = subscription.changePlan({
      currentPlan: plan('starter'),
      newPlan: plan('growth'),
      immediate: false,
      now: end,
      actorId: USER,
    });
    expect(result.ok && result.value.invoice).toBeNull();
    expect(result.ok && result.value.proration?.remainingDays).toBe(0);
  });

  it('schedules downgrades for the period end, applies them immediately on request, and clears them', () => {
    const { subscription } = start({ plan: plan('pro') });
    const scheduled = subscription.changePlan({
      currentPlan: plan('pro'),
      newPlan: plan('growth'),
      immediate: false,
      now: mid,
      actorId: USER,
    });
    expect(scheduled.ok && scheduled.value.kind).toBe('downgrade_scheduled');
    expect(scheduled.ok && scheduled.value.effectiveAt.toISOString()).toBe(
      '2026-05-01T09:00:00.000Z',
    );
    expect(subscription.planCode).toBe('pro');
    expect(subscription.scheduledPlanCode).toBe('growth');
    const cleared = subscription.changePlan({
      currentPlan: plan('pro'),
      newPlan: plan('pro'),
      immediate: false,
      now: mid,
      actorId: USER,
    });
    expect(cleared.ok && cleared.value.kind).toBe('schedule_cleared');
    expect(subscription.scheduledPlanCode).toBeNull();
    const same = subscription.changePlan({
      currentPlan: plan('pro'),
      newPlan: plan('pro'),
      immediate: false,
      now: mid,
      actorId: USER,
    });
    expect(!same.ok && same.error.code).toBe('BILLING_SAME_PLAN');
    const immediate = subscription.changePlan({
      currentPlan: plan('pro'),
      newPlan: plan('starter'),
      immediate: true,
      now: mid,
      actorId: USER,
    });
    expect(immediate.ok && immediate.value).toMatchObject({
      kind: 'downgrade_immediate',
      proration: null,
      invoice: null,
    });
    expect(subscription.planCode).toBe('starter');
    expect(subscription.pullChanges().map((c) => c.type)).toEqual([
      'started',
      'downgrade_scheduled',
      'schedule_cleared',
      'downgraded',
    ]);
  });

  it('during a trial picks the conversion plan, or converts now when immediate', () => {
    const { subscription } = start({ plan: plan('starter'), trialPlan: plan('pro') });
    const picked = subscription.changePlan({
      currentPlan: plan('pro'),
      newPlan: plan('growth'),
      immediate: false,
      now: mid,
      actorId: USER,
    });
    expect(picked.ok && picked.value.kind).toBe('trial_plan_scheduled');
    expect(subscription.status).toBe('trialing');
    expect(subscription.scheduledPlanCode).toBe('growth');
    const converted = subscription.changePlan({
      currentPlan: plan('pro'),
      newPlan: plan('growth'),
      immediate: true,
      now: mid,
      actorId: USER,
    });
    expect(converted.ok && converted.value.kind).toBe('trial_converted');
    expect(converted.ok && converted.value.invoice?.amount.amount).toBe(99_900n);
    const snap = subscription.snapshot();
    expect(snap).toMatchObject({
      status: 'active',
      planCode: 'growth',
      trialEndsAt: null,
      scheduledPlanCode: null,
      currentPeriodStart: mid,
    });
    expect(snap.currentPeriodEnd.toISOString()).toBe('2026-05-11T09:00:00.000Z');
  });

  it('refuses changes while past due or after the subscription ended', () => {
    const { subscription } = start();
    subscription.markPastDue(mid, 7, null);
    const pastDue = subscription.changePlan({
      currentPlan: plan('growth'),
      newPlan: plan('pro'),
      immediate: false,
      now: mid,
      actorId: USER,
    });
    expect(!pastDue.ok && pastDue.error.code).toBe('BILLING_SUBSCRIPTION_PAST_DUE');
    subscription.renew({ now: new Date('2026-04-20T09:00:00.000Z'), resolvePlan, actorId: null });
    expect(subscription.status).toBe('expired');
    const ended = subscription.changePlan({
      currentPlan: plan('growth'),
      newPlan: plan('pro'),
      immediate: false,
      now: mid,
      actorId: USER,
    });
    expect(!ended.ok && ended.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(() =>
      subscription.changePlan({
        currentPlan: plan('pro'),
        newPlan: plan('starter'),
        immediate: false,
        now: mid,
        actorId: USER,
      }),
    ).toThrow(/currentPlan/);
  });
});

describe('Subscription renewal, dunning and cancellation', () => {
  it('is not due before the period end and renews the same plan with a new invoice', () => {
    const { subscription } = start();
    expect(isDue(subscription.snapshot(), NOW)).toBe(false);
    expect(subscription.renew({ now: NOW, resolvePlan, actorId: null })).toEqual({
      ok: true,
      value: { kind: 'none', invoice: null },
    });
    const end = new Date('2026-05-01T09:00:00.000Z');
    const renewed = subscription.renew({
      now: new Date('2026-05-02T00:00:00.000Z'),
      resolvePlan,
      actorId: null,
    });
    expect(renewed.ok && renewed.value.kind).toBe('renewed');
    expect(renewed.ok && renewed.value.invoice?.periodStart).toEqual(end);
    expect(renewed.ok && renewed.value.invoice?.periodEnd.toISOString()).toBe(
      '2026-06-01T09:00:00.000Z',
    );
    expect(subscription.snapshot().currentPeriodStart).toEqual(end);
    expect(subscription.pullChanges().at(-1)).toMatchObject({
      type: 'renewed',
      reason: 'renewal',
      notifies: true,
    });
  });

  it('applies a scheduled downgrade at the period end', () => {
    const { subscription } = start({ plan: plan('pro') });
    subscription.changePlan({
      currentPlan: plan('pro'),
      newPlan: plan('starter'),
      immediate: false,
      now: NOW,
      actorId: USER,
    });
    const result = subscription.renew({
      now: new Date('2026-05-01T09:00:00.000Z'),
      resolvePlan,
      actorId: null,
    });
    expect(result.ok && result.value).toEqual({ kind: 'downgraded', invoice: null });
    expect(subscription.planCode).toBe('starter');
    expect(subscription.scheduledPlanCode).toBeNull();
  });

  it('ends a trial into the chosen plan, or cancels it when cancellation was requested', () => {
    const trial = start({ plan: plan('growth'), trialPlan: plan('pro') }).subscription;
    const trialEnd = new Date('2026-04-15T09:00:00.000Z');
    expect(isDue(trial.snapshot(), new Date('2026-04-14T00:00:00.000Z'))).toBe(false);
    const ended = trial.renew({
      now: new Date('2026-04-15T10:00:00.000Z'),
      resolvePlan,
      actorId: null,
    });
    expect(ended.ok && ended.value.kind).toBe('trial_ended');
    expect(ended.ok && ended.value.invoice?.amount.amount).toBe(99_900n);
    expect(trial.snapshot()).toMatchObject({
      status: 'active',
      planCode: 'growth',
      trialEndsAt: null,
      currentPeriodStart: trialEnd,
    });
    expect(trial.snapshot().currentPeriodEnd.toISOString()).toBe('2026-05-15T09:00:00.000Z');

    const cancelled = start({ plan: plan('growth'), trialPlan: plan('pro') }).subscription;
    expect(cancelled.requestCancellation(NOW, USER)).toEqual({
      ok: true,
      value: { changed: true },
    });
    expect(cancelled.requestCancellation(NOW, USER)).toEqual({
      ok: true,
      value: { changed: false },
    });
    expect(cancelled.scheduledPlanCode).toBeNull();
    const result = cancelled.renew({ now: trialEnd, resolvePlan, actorId: null });
    expect(result.ok && result.value.kind).toBe('cancelled');
    expect(cancelled.snapshot()).toMatchObject({
      status: 'cancelled',
      cancelAtPeriodEnd: false,
      trialEndsAt: null,
    });
    expect(cancelled.requestCancellation(trialEnd, USER).ok).toBe(false);
  });

  it('fails renewal when the target plan was retired', () => {
    const { subscription } = start();
    const result = subscription.renew({
      now: new Date('2026-05-01T09:00:00.000Z'),
      resolvePlan: () => null,
      actorId: null,
    });
    expect(!result.ok && result.error.code).toBe('BILLING_PLAN_NOT_FOUND');
  });

  it('runs dunning: past due with grace, recovery, or expiry after grace', () => {
    const { subscription } = start();
    const failedAt = new Date('2026-05-02T00:00:00.000Z');
    expect(subscription.recover(failedAt, null)).toEqual({ ok: true, value: { changed: false } });
    expect(subscription.markPastDue(failedAt, 7, null)).toEqual({
      ok: true,
      value: { changed: true },
    });
    expect(subscription.markPastDue(failedAt, 7, null)).toEqual({
      ok: true,
      value: { changed: false },
    });
    expect(subscription.snapshot().graceUntil?.toISOString()).toBe('2026-05-09T00:00:00.000Z');
    expect(isDue(subscription.snapshot(), new Date('2026-05-08T00:00:00.000Z'))).toBe(false);
    expect(subscription.recover(failedAt, null)).toEqual({ ok: true, value: { changed: true } });
    expect(subscription.snapshot()).toMatchObject({ status: 'active', graceUntil: null });
    subscription.markPastDue(failedAt, 7, null);
    const expired = subscription.renew({
      now: new Date('2026-05-09T00:00:00.000Z'),
      resolvePlan,
      actorId: null,
    });
    expect(expired.ok && expired.value.kind).toBe('expired');
    expect(subscription.status).toBe('expired');
    expect(subscription.recover(failedAt, null).ok).toBe(false);
    expect(
      subscription.renew({ now: new Date('2026-06-09T00:00:00.000Z'), resolvePlan, actorId: null }),
    ).toEqual({ ok: true, value: { kind: 'none', invoice: null } });
    const types = subscription.pullChanges().map((c) => c.type);
    expect(types).toEqual(['started', 'past_due', 'recovered', 'past_due', 'expired']);
  });

  it('cannot mark a trial past due', () => {
    const trial = start({ plan: plan('growth'), trialPlan: plan('pro') }).subscription;
    const result = trial.markPastDue(NOW, 7, null);
    expect(!result.ok && result.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('lets a platform admin override the plan from any status', () => {
    const { subscription } = start();
    subscription.markPastDue(NOW, 7, null);
    subscription.renew({ now: new Date('2026-04-09T00:00:00.000Z'), resolvePlan, actorId: null });
    expect(subscription.status).toBe('expired');
    expect(
      subscription.adminOverride({
        plan: plan('pro'),
        reason: 'x',
        billingCycle: null,
        now: NOW,
        actorId: USER,
      }).ok,
    ).toBe(false);
    const at = new Date('2026-04-10T00:00:00.000Z');
    expect(
      subscription.adminOverride({
        plan: plan('pro'),
        reason: 'Partner programme',
        billingCycle: 'year',
        now: at,
        actorId: USER,
      }).ok,
    ).toBe(true);
    expect(subscription.snapshot()).toMatchObject({
      status: 'active',
      planCode: 'pro',
      billingCycle: 'year',
      overrideReason: 'Partner programme',
      graceUntil: null,
      currentPeriodStart: at,
    });
    expect(subscription.snapshot().currentPeriodEnd.toISOString()).toBe('2027-04-10T00:00:00.000Z');
    expect(subscription.pullChanges().at(-1)).toMatchObject({
      type: 'admin_override',
      reason: 'admin_override',
      fromPlanCode: 'growth',
      toPlanCode: 'pro',
    });
  });

  it('declares which changes notify other modules', () => {
    const silent = Object.entries(SUBSCRIPTION_CHANGE_META)
      .filter(([, m]) => !m.notifies)
      .map(([k]) => k);
    expect(silent.sort()).toEqual([
      'cancel_scheduled',
      'downgrade_scheduled',
      'schedule_cleared',
      'trial_plan_scheduled',
    ]);
  });
});
