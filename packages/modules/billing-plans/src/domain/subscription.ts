import {
  CommonErrors,
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { addBillingCycle, addDays, type BillingCycle } from './billing-cycle';
import { type BillingInvoiceDraft, type SubscriptionId } from './billing-invoice';
import { BillingErrors } from './errors';
import { planPrice, type Plan } from './plan';
import { makeChange, type SubscriptionChange } from './subscription-change';
import {
  planChange,
  periodInvoice,
  type PlanChangeArgs,
  type PlanChangeOutcome,
} from './subscription-plan-change';
import { isUntouchedStart, type SubscriptionProps } from './subscription-props';
import { renewal, type RenewalArgs, type RenewalKind } from './subscription-renewal';
import { isTerminalStatus, transition, type SubscriptionStatus } from './subscription-status';

export interface StartSubscriptionArgs {
  readonly plan: Plan;
  /** A higher (or equal) tier to try first; the subscription converts to `plan` when it ends. */
  readonly trialPlan: Plan | null;
  readonly billingCycle: BillingCycle;
  readonly now: Date;
  readonly actorId: UserId | null;
}

export interface NewSubscriptionArgs extends StartSubscriptionArgs {
  readonly id: SubscriptionId;
  readonly organizationId: OrganizationId;
}

export interface AdminOverrideArgs {
  readonly plan: Plan;
  readonly reason: string;
  readonly billingCycle: BillingCycle | null;
  readonly now: Date;
  readonly actorId: UserId | null;
}

export interface StartOutcome {
  readonly invoice: BillingInvoiceDraft | null;
}

/**
 * One subscription per organization. Methods apply the rules (shared with the SQL functions), update
 * the snapshot and record a `SubscriptionChange`; repositories persist snapshot and changes together.
 */
export class Subscription {
  private props: SubscriptionProps;
  private readonly pending: SubscriptionChange[] = [];

  private constructor(props: SubscriptionProps) {
    this.props = props;
  }

  static rehydrate(props: SubscriptionProps): Subscription {
    return new Subscription({ ...props });
  }

  /** Registration: the chosen plan starts now, or a trial of a higher tier that converts to it. */
  static start(
    args: NewSubscriptionArgs,
  ): Result<{ subscription: Subscription; outcome: StartOutcome }, DomainError> {
    const draft = new Subscription({
      id: args.id,
      organizationId: args.organizationId,
      planCode: args.plan.code,
      status: 'active',
      billingCycle: args.billingCycle,
      currentPeriodStart: args.now,
      currentPeriodEnd: addBillingCycle(args.now, args.billingCycle),
      trialEndsAt: null,
      scheduledPlanCode: null,
      scheduledAt: null,
      cancelAtPeriodEnd: false,
      graceUntil: null,
      overrideReason: null,
      version: 1,
      createdAt: args.now,
      updatedAt: args.now,
    });
    const outcome = draft.applyStart(args, null);
    return outcome.ok ? ok({ subscription: draft, outcome: outcome.value }) : outcome;
  }

  /**
   * A cancelled or expired organization subscribes again (same row, `reactivate` transition). Trials are
   * a registration offer: re-subscribing never takes one, otherwise cancel -> expire -> start would hand
   * out a fresh trial every time.
   */
  resubscribe(args: StartSubscriptionArgs): Result<StartOutcome, DomainError> {
    if (!isTerminalStatus(this.props.status)) {
      return err(BillingErrors.SubscriptionExists({ status: this.props.status }));
    }
    if (args.trialPlan !== null) {
      return err(
        BillingErrors.TrialNotAvailable({
          planCode: args.trialPlan.code,
          reason: 'trials are offered at registration only',
        }),
      );
    }
    const status = transition(this.props.status, 'reactivate');
    if (!status.ok) return status;
    return this.applyStart(args, status.value);
  }

  /**
   * The sign-up flow asked for a trial after the OrganizationCreated handler had already started the
   * chosen plan: an untouched first start on that same plan becomes the trial. The repository voids the
   * first-period invoice, if any, because the trial replaces that period.
   */
  adoptTrial(args: StartSubscriptionArgs): Result<StartOutcome, DomainError> {
    if (
      args.trialPlan === null ||
      args.plan.code !== this.props.planCode ||
      !isUntouchedStart(this.props)
    ) {
      return err(BillingErrors.SubscriptionExists({ status: this.props.status }));
    }
    return this.applyStart(args, this.props.status);
  }

  private applyStart(
    args: StartSubscriptionArgs,
    status: SubscriptionStatus | null,
  ): Result<StartOutcome, DomainError> {
    const { plan, trialPlan, now, actorId } = args;
    const from = status === null ? null : this.props.planCode;
    if (trialPlan !== null) {
      if (trialPlan.trialDays <= 0)
        return err(BillingErrors.TrialNotAvailable({ planCode: trialPlan.code }));
      if (planPrice(trialPlan, args.billingCycle).lessThan(planPrice(plan, args.billingCycle))) {
        return err(
          BillingErrors.TrialPlanNotHigher({ planCode: trialPlan.code, chosen: plan.code }),
        );
      }
      const trialEndsAt = addDays(now, trialPlan.trialDays);
      this.props = {
        ...this.props,
        status: 'trialing',
        planCode: trialPlan.code,
        billingCycle: args.billingCycle,
        currentPeriodStart: now,
        currentPeriodEnd: trialEndsAt,
        trialEndsAt,
        scheduledPlanCode: plan.code,
        scheduledAt: trialEndsAt,
        cancelAtPeriodEnd: false,
        graceUntil: null,
        overrideReason: null,
      };
      this.record(
        makeChange('trial_started', {
          fromPlanCode: from,
          toPlanCode: trialPlan.code,
          at: now,
          actorId,
        }),
      );
      return ok({ invoice: null });
    }
    const periodEnd = addBillingCycle(now, args.billingCycle);
    this.props = {
      ...this.props,
      status: 'active',
      planCode: plan.code,
      billingCycle: args.billingCycle,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      trialEndsAt: null,
      scheduledPlanCode: null,
      scheduledAt: null,
      cancelAtPeriodEnd: false,
      graceUntil: null,
      overrideReason: null,
    };
    this.record(
      makeChange('started', { fromPlanCode: from, toPlanCode: plan.code, at: now, actorId }),
    );
    return ok({ invoice: periodInvoice(this.props, plan, now, periodEnd) });
  }

  changePlan(args: PlanChangeArgs): Result<PlanChangeOutcome, DomainError> {
    const result = planChange(this.props, args);
    if (!result.ok) return result;
    this.props = result.value.props;
    this.record(result.value.change);
    return ok(result.value.outcome);
  }

  /** Cancellation takes effect at the period (or trial) end; asking twice is a no-op. */
  requestCancellation(
    now: Date,
    actorId: UserId | null,
  ): Result<{ changed: boolean }, DomainError> {
    if (isTerminalStatus(this.props.status)) {
      return err(
        CommonErrors.InvalidStateTransition({
          from: this.props.status,
          event: 'cancel',
          aggregate: 'subscription',
        }),
      );
    }
    if (this.props.cancelAtPeriodEnd) return ok({ changed: false });
    this.props = {
      ...this.props,
      cancelAtPeriodEnd: true,
      scheduledPlanCode: null,
      scheduledAt: null,
    };
    this.record(
      makeChange('cancel_scheduled', {
        fromPlanCode: this.props.planCode,
        toPlanCode: this.props.planCode,
        at: now,
        actorId,
      }),
    );
    return ok({ changed: true });
  }

  renew(
    args: RenewalArgs,
  ): Result<{ kind: RenewalKind; invoice: BillingInvoiceDraft | null }, DomainError> {
    const result = renewal(this.props, args);
    if (!result.ok) return result;
    this.props = result.value.props;
    if (result.value.change) this.record(result.value.change);
    return ok({ kind: result.value.kind, invoice: result.value.invoice });
  }

  /** A failed renewal payment starts dunning: entitlements continue for `graceDays`, then expire. */
  markPastDue(
    now: Date,
    graceDays: number,
    actorId: UserId | null,
  ): Result<{ changed: boolean }, DomainError> {
    if (this.props.status === 'past_due') return ok({ changed: false });
    const status = transition(this.props.status, 'payment_failed');
    if (!status.ok) return status;
    this.props = { ...this.props, status: status.value, graceUntil: addDays(now, graceDays) };
    this.record(
      makeChange('past_due', {
        fromPlanCode: this.props.planCode,
        toPlanCode: this.props.planCode,
        at: now,
        actorId,
      }),
    );
    return ok({ changed: true });
  }

  /** The outstanding invoice was paid: dunning ends. */
  recover(now: Date, actorId: UserId | null): Result<{ changed: boolean }, DomainError> {
    if (this.props.status === 'active') return ok({ changed: false });
    const status = transition(this.props.status, 'payment_recovered');
    if (!status.ok) return status;
    this.props = { ...this.props, status: status.value, graceUntil: null };
    this.record(
      makeChange('recovered', {
        fromPlanCode: this.props.planCode,
        toPlanCode: this.props.planCode,
        at: now,
        actorId,
      }),
    );
    return ok({ changed: true });
  }

  /** Platform admin puts the organization on a plan, complimentary, with a fresh period starting now. */
  adminOverride(args: AdminOverrideArgs): Result<void, DomainError> {
    const reason = args.reason.trim();
    if (reason.length < 3)
      return err(CommonErrors.ValidationFailed({ field: 'reason', reason: 'too short' }));
    const cycle = args.billingCycle ?? this.props.billingCycle;
    const from = this.props.planCode;
    this.props = {
      ...this.props,
      status: 'active',
      planCode: args.plan.code,
      billingCycle: cycle,
      currentPeriodStart: args.now,
      currentPeriodEnd: addBillingCycle(args.now, cycle),
      trialEndsAt: null,
      scheduledPlanCode: null,
      scheduledAt: null,
      cancelAtPeriodEnd: false,
      graceUntil: null,
      overrideReason: reason,
    };
    this.record(
      makeChange('admin_override', {
        fromPlanCode: from,
        toPlanCode: args.plan.code,
        at: args.now,
        actorId: args.actorId,
      }),
    );
    return ok();
  }

  /** Changes recorded since the last pull; repositories persist them with the snapshot. */
  pullChanges(): SubscriptionChange[] {
    return this.pending.splice(0, this.pending.length);
  }

  snapshot(): SubscriptionProps {
    return { ...this.props };
  }

  get id(): SubscriptionId {
    return this.props.id;
  }
  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get planCode(): string {
    return this.props.planCode;
  }
  get status(): SubscriptionStatus {
    return this.props.status;
  }
  get billingCycle(): BillingCycle {
    return this.props.billingCycle;
  }
  get version(): number {
    return this.props.version;
  }
  get scheduledPlanCode(): string | null {
    return this.props.scheduledPlanCode;
  }
  get cancelAtPeriodEnd(): boolean {
    return this.props.cancelAtPeriodEnd;
  }

  private record(change: SubscriptionChange): void {
    this.pending.push(change);
  }
}
