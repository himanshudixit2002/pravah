import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { toUsageMeterDto } from '../contracts/mappers';
import { type UsageSummaryDto } from '../contracts/schemas';
import { effectivePlanCode } from '../domain/entitlements';
import {
  type PlanRepository,
  type SubscriptionRepository,
  type UsageCounterSource,
} from '../domain/ports';
import { usageMeters } from '../domain/usage-meter';
import { requireMember } from './authorization';
import { loadPlan } from './deps';

/** Dashboard meters: every limit of the effective plan with used and remaining; any member may look. */
export class GetUsageSummaryQuery {
  constructor(
    private readonly deps: {
      readonly plans: PlanRepository;
      readonly subscriptions: SubscriptionRepository;
      readonly usage: UsageCounterSource;
    },
  ) {}

  async execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<UsageSummaryDto> {
    const org = requireMember(ctx);
    if (!org.ok) return org;
    const now = ctx.clock.now();
    const subscription = await this.deps.subscriptions.findByOrganization(org.value);
    if (!subscription.ok) return subscription;
    const props = subscription.value?.snapshot() ?? null;
    const effective = effectivePlanCode(props, now);
    const plan = await loadPlan(this.deps.plans, effective);
    if (!plan.ok) return plan;
    const counts = await this.deps.usage.counts(org.value);
    if (!counts.ok) return counts;
    return ok({
      planCode: props?.planCode ?? effective,
      effectivePlanCode: effective,
      status: props?.status ?? null,
      meters: usageMeters(plan.value, counts.value).map(toUsageMeterDto),
      asOf: now.toISOString(),
    });
  }
}
