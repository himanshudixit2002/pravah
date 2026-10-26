import {
  type AdminOverrideSubscriptionInput,
  type SubscriptionDto,
  type SubscriptionViewDto,
  type UsageSummaryDto,
} from '@pravah/billing-plans';
import {
  CommonErrors,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type Clock,
  type OrganizationId,
} from '@pravah/kernel';
import {
  type BillingGateway,
  type BusinessPlan,
  type PlanOverrideCommand,
  type UsageMeter,
} from '../../domain/ports';

/** The slice of `BillingPlansModule` this context calls (its public use cases). */
export interface BillingPlansApi {
  readonly getSubscription: {
    execute(input: Record<string, never>, ctx: ActorContext): AsyncResult<SubscriptionViewDto>;
  };
  readonly getUsageSummary: {
    execute(input: Record<string, never>, ctx: ActorContext): AsyncResult<UsageSummaryDto>;
  };
  readonly adminOverrideSubscription: {
    execute(input: AdminOverrideSubscriptionInput, ctx: ActorContext): AsyncResult<SubscriptionDto>;
  };
}

export function planFromSubscription(s: SubscriptionDto): BusinessPlan {
  return {
    planCode: s.planCode,
    status: s.status,
    billingCycle: s.billingCycle,
    currentPeriodEnd: new Date(s.currentPeriodEnd),
    trialEndsAt: s.trialEndsAt === null ? null : new Date(s.trialEndsAt),
    overrideReason: s.overrideReason,
  };
}

/**
 * billing-plans through its public API. Billing's member queries read the organization from the
 * context, so the admin's context is scoped to the business being looked at; billing's SQL
 * functions admit platform admins (`app.billing_is_member_or_service`).
 */
export class BillingPlansGateway implements BillingGateway {
  constructor(private readonly billing: BillingPlansApi) {}

  async planOf(
    organizationId: OrganizationId,
    ctx: ActorContext,
  ): AsyncResult<BusinessPlan | null> {
    const view = await this.billing.getSubscription.execute({}, { ...ctx, organizationId });
    if (!view.ok) return view.error.code === 'BILLING_SUBSCRIPTION_NOT_FOUND' ? ok(null) : view;
    return ok(planFromSubscription(view.value.subscription));
  }

  async usageOf(
    organizationId: OrganizationId,
    ctx: ActorContext,
  ): AsyncResult<readonly UsageMeter[]> {
    const summary = await this.billing.getUsageSummary.execute({}, { ...ctx, organizationId });
    if (!summary.ok) return summary;
    return ok(
      summary.value.meters.map((m) => ({
        key: m.key,
        limit: m.limit,
        used: m.used,
        remaining: m.remaining,
      })),
    );
  }

  async overridePlan(command: PlanOverrideCommand, ctx: ActorContext): AsyncResult<BusinessPlan> {
    const subscription = await this.billing.adminOverrideSubscription.execute(
      {
        organizationId: command.organizationId,
        planCode: command.planCode,
        reason: command.reason,
        billingCycle: command.billingCycle,
      },
      ctx,
    );
    return subscription.ok ? ok(planFromSubscription(subscription.value)) : subscription;
  }
}

const PERIOD_MS: Readonly<Record<'month' | 'year', number>> = {
  month: 30 * 86_400_000,
  year: 365 * 86_400_000,
};

/** Plans and meters held in maps, for tests and demos that do not wire billing-plans. */
export class InMemoryBillingGateway implements BillingGateway {
  private readonly plans = new Map<string, BusinessPlan>();
  private readonly usage = new Map<string, readonly UsageMeter[]>();
  /** When set, every call fails with this error (to exercise degraded detail views). */
  failWith: ReturnType<typeof CommonErrors.Unexpected> | null = null;

  constructor(
    private readonly clock: Clock,
    private readonly knownPlans: readonly string[] = ['starter', 'growth', 'pro'],
  ) {}

  setPlan(organizationId: OrganizationId, plan: BusinessPlan): void {
    this.plans.set(organizationId, plan);
  }

  setUsage(organizationId: OrganizationId, meters: readonly UsageMeter[]): void {
    this.usage.set(organizationId, meters);
  }

  planOf(organizationId: OrganizationId): AsyncResult<BusinessPlan | null> {
    if (this.failWith !== null) return Promise.resolve(err(this.failWith));
    return Promise.resolve(ok(this.plans.get(organizationId) ?? null));
  }

  usageOf(organizationId: OrganizationId): AsyncResult<readonly UsageMeter[]> {
    if (this.failWith !== null) return Promise.resolve(err(this.failWith));
    return Promise.resolve(ok(this.usage.get(organizationId) ?? []));
  }

  overridePlan(command: PlanOverrideCommand): AsyncResult<BusinessPlan> {
    if (this.failWith !== null) return Promise.resolve(err(this.failWith));
    if (!this.knownPlans.includes(command.planCode)) {
      return Promise.resolve(err(CommonErrors.NotFound({ planCode: command.planCode })));
    }
    const current = this.plans.get(command.organizationId);
    const cycle = command.billingCycle ?? (current?.billingCycle === 'year' ? 'year' : 'month');
    const plan: BusinessPlan = {
      planCode: command.planCode,
      status: 'active',
      billingCycle: cycle,
      currentPeriodEnd: new Date(this.clock.now().getTime() + PERIOD_MS[cycle]),
      trialEndsAt: null,
      overrideReason: command.reason,
    };
    this.plans.set(command.organizationId, plan);
    return Promise.resolve(ok(plan));
  }
}
