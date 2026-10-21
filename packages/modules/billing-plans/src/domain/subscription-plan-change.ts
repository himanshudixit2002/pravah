import { CommonErrors, err, ok, type DomainError, type Result, type UserId } from '@pravah/kernel';
import { addBillingCycle, addDays, DEFAULT_GRACE_DAYS } from './billing-cycle';
import { draftInvoice, type BillingInvoiceDraft } from './billing-invoice';
import { BillingErrors } from './errors';
import { isFreePlan, planPrice, type Plan } from './plan';
import { prorate, type Proration } from './proration';
import { makeChange, type SubscriptionChange } from './subscription-change';
import { type SubscriptionProps } from './subscription-props';
import { isTerminalStatus, transition } from './subscription-status';

export type PlanChangeKind =
  | 'upgrade'
  | 'downgrade_scheduled'
  | 'downgrade_immediate'
  | 'schedule_cleared'
  | 'trial_plan_scheduled'
  | 'trial_converted';

export interface PlanChangeArgs {
  readonly currentPlan: Plan;
  readonly newPlan: Plan;
  readonly immediate: boolean;
  readonly now: Date;
  readonly actorId: UserId | null;
}

export interface PlanChangeOutcome {
  readonly kind: PlanChangeKind;
  readonly proration: Proration | null;
  readonly invoice: BillingInvoiceDraft | null;
  readonly effectiveAt: Date;
}

export interface PlanChangeResult {
  readonly props: SubscriptionProps;
  readonly change: SubscriptionChange;
  readonly outcome: PlanChangeOutcome;
}

/** Invoice for a whole period of a paid plan, due after the grace window; nothing for free plans. */
export function periodInvoice(
  props: SubscriptionProps,
  plan: Plan,
  periodStart: Date,
  periodEnd: Date,
): BillingInvoiceDraft | null {
  if (isFreePlan(plan)) return null;
  return draftInvoice({
    organizationId: props.organizationId,
    subscriptionId: props.id,
    kind: 'subscription',
    periodStart,
    periodEnd,
    amount: planPrice(plan, props.billingCycle),
    dueAt: addDays(periodStart, DEFAULT_GRACE_DAYS),
  });
}

/**
 * Rules for ChangePlan, mirrored by `billing_change_plan` in SQL:
 * - upgrades (higher price for the cycle) apply now; the net proration is invoiced immediately;
 * - downgrades are scheduled for the period end unless `immediate`, which forfeits remaining value;
 * - during a trial the change only picks the plan the trial converts to, unless `immediate`, which
 *   ends the trial now and starts a full paid period;
 * - choosing the current plan clears a scheduled downgrade; otherwise it is `SamePlan`;
 * - past-due subscriptions must settle their invoice first; terminal ones must re-subscribe.
 */
export function planChange(
  props: SubscriptionProps,
  args: PlanChangeArgs,
): Result<PlanChangeResult, DomainError> {
  if (args.currentPlan.code !== props.planCode) {
    throw new Error(`planChange: currentPlan ${args.currentPlan.code} is not ${props.planCode}`);
  }
  const { newPlan, now, actorId } = args;
  if (isTerminalStatus(props.status)) {
    return err(
      CommonErrors.InvalidStateTransition({
        from: props.status,
        event: 'change_plan',
        aggregate: 'subscription',
      }),
    );
  }
  if (props.status === 'past_due') return err(BillingErrors.SubscriptionPastDue());
  const from = props.planCode;
  const base = { fromPlanCode: from, toPlanCode: newPlan.code, at: now, actorId };

  if (newPlan.code === props.planCode) {
    if (props.scheduledPlanCode === null) return err(BillingErrors.SamePlan({ planCode: from }));
    return ok({
      props: { ...props, scheduledPlanCode: null, scheduledAt: null },
      change: makeChange('schedule_cleared', base),
      outcome: { kind: 'schedule_cleared', proration: null, invoice: null, effectiveAt: now },
    });
  }

  if (props.status === 'trialing') {
    if (!args.immediate) {
      return ok({
        props: { ...props, scheduledPlanCode: newPlan.code, scheduledAt: props.trialEndsAt },
        change: makeChange('trial_plan_scheduled', base),
        outcome: { kind: 'trial_plan_scheduled', proration: null, invoice: null, effectiveAt: now },
      });
    }
    const status = transition(props.status, 'trial_end');
    if (!status.ok) return status;
    const periodEnd = addBillingCycle(now, props.billingCycle);
    const next: SubscriptionProps = {
      ...props,
      status: status.value,
      planCode: newPlan.code,
      trialEndsAt: null,
      scheduledPlanCode: null,
      scheduledAt: null,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
    };
    return ok({
      props: next,
      change: makeChange('trial_converted', base),
      outcome: {
        kind: 'trial_converted',
        proration: null,
        invoice: periodInvoice(next, newPlan, now, periodEnd),
        effectiveAt: now,
      },
    });
  }

  const currentPrice = planPrice(args.currentPlan, props.billingCycle);
  const newPrice = planPrice(newPlan, props.billingCycle);
  if (newPrice.greaterThan(currentPrice)) {
    const proration = prorate({
      currentPrice,
      newPrice,
      periodStart: props.currentPeriodStart,
      periodEnd: props.currentPeriodEnd,
      now,
    });
    const invoice = proration.net.isPositive()
      ? draftInvoice({
          organizationId: props.organizationId,
          subscriptionId: props.id,
          kind: 'proration',
          periodStart: now,
          periodEnd: props.currentPeriodEnd,
          amount: proration.net,
          dueAt: addDays(now, DEFAULT_GRACE_DAYS),
        })
      : null;
    return ok({
      props: { ...props, planCode: newPlan.code, scheduledPlanCode: null, scheduledAt: null },
      change: makeChange('upgraded', { ...base, prorationMinor: proration.net.amount }),
      outcome: { kind: 'upgrade', proration, invoice, effectiveAt: now },
    });
  }

  if (args.immediate) {
    return ok({
      props: { ...props, planCode: newPlan.code, scheduledPlanCode: null, scheduledAt: null },
      change: makeChange('downgraded', base),
      outcome: { kind: 'downgrade_immediate', proration: null, invoice: null, effectiveAt: now },
    });
  }
  return ok({
    props: { ...props, scheduledPlanCode: newPlan.code, scheduledAt: props.currentPeriodEnd },
    change: makeChange('downgrade_scheduled', base),
    outcome: {
      kind: 'downgrade_scheduled',
      proration: null,
      invoice: null,
      effectiveAt: props.currentPeriodEnd,
    },
  });
}
