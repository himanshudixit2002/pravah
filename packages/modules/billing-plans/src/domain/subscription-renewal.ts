import { CommonErrors, err, ok, type DomainError, type Result, type UserId } from '@pravah/kernel';
import { addBillingCycle } from './billing-cycle';
import { type BillingInvoiceDraft } from './billing-invoice';
import { BillingErrors } from './errors';
import { type Plan, type PlanCode } from './plan';
import { makeChange, type SubscriptionChange } from './subscription-change';
import { periodInvoice } from './subscription-plan-change';
import { type SubscriptionProps } from './subscription-props';
import { transition } from './subscription-status';

export type RenewalKind =
  'none' | 'renewed' | 'trial_ended' | 'downgraded' | 'cancelled' | 'expired';

export interface RenewalArgs {
  readonly now: Date;
  /** Plans by code; a missing plan is an expected failure (a retired plan), not a crash. */
  readonly resolvePlan: (code: PlanCode) => Plan | null;
  readonly actorId: UserId | null;
}

export interface RenewalResult {
  readonly props: SubscriptionProps;
  readonly change: SubscriptionChange | null;
  readonly kind: RenewalKind;
  readonly invoice: BillingInvoiceDraft | null;
}

/** Whether the renewal job has anything to do for this subscription at `now`. */
export function isDue(props: SubscriptionProps, now: Date): boolean {
  const t = now.getTime();
  switch (props.status) {
    case 'trialing':
      return props.trialEndsAt !== null && props.trialEndsAt.getTime() <= t;
    case 'active':
      return props.currentPeriodEnd.getTime() <= t;
    case 'past_due':
      return props.graceUntil !== null && props.graceUntil.getTime() <= t;
    case 'cancelled':
    case 'expired':
      return false;
  }
}

/**
 * One step of the renewal job, mirrored by `billing_renew_subscription` in SQL:
 * - a trial that ended converts to the scheduled (chosen) plan, or cancels when cancellation was requested;
 * - an active period that ended cancels, moves to the scheduled downgrade, or renews the same plan;
 * - a past-due subscription whose grace ran out expires.
 * New periods start where the old one ended so periods stay contiguous; paid plans get an invoice.
 * Renewal does not look at earlier invoices: dunning starts only from a `PaymentFailed` event, so an
 * organization that never attempts payment keeps renewing with invoices left `due`.
 * TODO(later-overdue-sweep): the payments module's dunning job marks subscriptions with an invoice past
 * `dueAt` as past_due (MarkPastDue) before the renewal job runs.
 */
export function renewal(
  props: SubscriptionProps,
  args: RenewalArgs,
): Result<RenewalResult, DomainError> {
  if (!isDue(props, args.now)) return ok({ props, change: null, kind: 'none', invoice: null });
  const { now, actorId } = args;
  const at = now;

  if (props.status === 'past_due') {
    const status = transition(props.status, 'expire');
    if (!status.ok) return status;
    const next = { ...props, status: status.value, scheduledPlanCode: null, scheduledAt: null };
    const change = makeChange('expired', {
      fromPlanCode: props.planCode,
      toPlanCode: props.planCode,
      at,
      actorId,
    });
    return ok({ props: next, change, kind: 'expired', invoice: null });
  }

  if (props.cancelAtPeriodEnd) {
    const status = transition(props.status, 'cancel');
    if (!status.ok) return status;
    const next: SubscriptionProps = {
      ...props,
      status: status.value,
      trialEndsAt: null,
      scheduledPlanCode: null,
      scheduledAt: null,
      cancelAtPeriodEnd: false,
    };
    const change = makeChange('cancelled', {
      fromPlanCode: props.planCode,
      toPlanCode: props.planCode,
      at,
      actorId,
    });
    return ok({ props: next, change, kind: 'cancelled', invoice: null });
  }

  const targetCode = props.scheduledPlanCode ?? props.planCode;
  const target = args.resolvePlan(targetCode);
  if (target === null) return err(BillingErrors.PlanNotFound({ planCode: targetCode }));
  const periodStart =
    props.status === 'trialing' && props.trialEndsAt ? props.trialEndsAt : props.currentPeriodEnd;
  const periodEnd = addBillingCycle(periodStart, props.billingCycle);

  if (props.status === 'trialing') {
    const status = transition(props.status, 'trial_end');
    if (!status.ok) return status;
    const next: SubscriptionProps = {
      ...props,
      status: status.value,
      planCode: target.code,
      trialEndsAt: null,
      scheduledPlanCode: null,
      scheduledAt: null,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
    };
    const change = makeChange('trial_ended', {
      fromPlanCode: props.planCode,
      toPlanCode: target.code,
      at,
      actorId,
    });
    return ok({
      props: next,
      change,
      kind: 'trial_ended',
      invoice: periodInvoice(next, target, periodStart, periodEnd),
    });
  }

  if (props.status !== 'active') {
    return err(
      CommonErrors.InvalidStateTransition({
        from: props.status,
        event: 'renew',
        aggregate: 'subscription',
      }),
    );
  }
  const downgrade = props.scheduledPlanCode !== null;
  const next: SubscriptionProps = {
    ...props,
    planCode: target.code,
    scheduledPlanCode: null,
    scheduledAt: null,
    currentPeriodStart: periodStart,
    currentPeriodEnd: periodEnd,
  };
  const change = makeChange(downgrade ? 'downgraded' : 'renewed', {
    fromPlanCode: props.planCode,
    toPlanCode: target.code,
    at,
    actorId,
  });
  return ok({
    props: next,
    change,
    kind: downgrade ? 'downgraded' : 'renewed',
    invoice: periodInvoice(next, target, periodStart, periodEnd),
  });
}
