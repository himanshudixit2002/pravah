import { ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { toPlanDto, toSubscriptionDto } from '../contracts/mappers';
import { type SubscriptionViewDto } from '../contracts/schemas';
import { effectivePlanCode } from '../domain/entitlements';
import { type PlanRepository, type SubscriptionRepository } from '../domain/ports';
import { requireMember } from './authorization';
import { loadPlan, loadSubscription } from './deps';

/** Builds the billing-page view for a subscription. Shared by several use cases. */
export async function subscriptionView(
  deps: { readonly plans: PlanRepository; readonly subscriptions: SubscriptionRepository },
  organizationId: OrganizationId,
  now: Date,
): AsyncResult<SubscriptionViewDto> {
  const subscription = await loadSubscription(deps.subscriptions, organizationId);
  if (!subscription.ok) return subscription;
  const props = subscription.value.snapshot();
  const plan = await loadPlan(deps.plans, props.planCode);
  if (!plan.ok) return plan;
  let scheduledPlan = null;
  if (props.scheduledPlanCode !== null) {
    const scheduled = await deps.plans.findByCode(props.scheduledPlanCode);
    if (!scheduled.ok) return scheduled;
    scheduledPlan = scheduled.value === null ? null : toPlanDto(scheduled.value);
  }
  return ok({
    subscription: toSubscriptionDto(props),
    plan: toPlanDto(plan.value),
    scheduledPlan,
    effectivePlanCode: effectivePlanCode(props, now),
  });
}

/** The organization's subscription with its plan; any member may look. */
export class GetSubscriptionQuery {
  constructor(
    private readonly deps: {
      readonly plans: PlanRepository;
      readonly subscriptions: SubscriptionRepository;
    },
  ) {}

  execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<SubscriptionViewDto> {
    const org = requireMember(ctx);
    if (!org.ok) return Promise.resolve(org);
    return subscriptionView(this.deps, org.value, ctx.clock.now());
  }
}
