import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { PreviewPlanChangeInputSchema, type PreviewPlanChangeInput } from '../contracts/inputs';
import { toMoneyDto, toProrationDto } from '../contracts/mappers';
import { type PlanChangePreviewDto } from '../contracts/schemas';
import { type PlanRepository, type SubscriptionRepository } from '../domain/ports';
import { Subscription } from '../domain/subscription';
import { requireMember } from './authorization';
import { loadPlan, loadSelectablePlan, loadSubscription, parseInput } from './deps';

/** "What happens if I switch?" for the plan picker: runs the aggregate rules without persisting. */
export class PreviewPlanChangeQuery {
  constructor(
    private readonly deps: {
      readonly plans: PlanRepository;
      readonly subscriptions: SubscriptionRepository;
    },
  ) {}

  async execute(
    input: PreviewPlanChangeInput,
    ctx: ActorContext,
  ): AsyncResult<PlanChangePreviewDto> {
    const parsed = parseInput(PreviewPlanChangeInputSchema, input);
    if (!parsed.ok) return parsed;
    const org = requireMember(ctx);
    if (!org.ok) return org;
    const newPlan = await loadSelectablePlan(this.deps.plans, parsed.value.planCode, ctx);
    if (!newPlan.ok) return newPlan;
    const subscription = await loadSubscription(this.deps.subscriptions, org.value);
    if (!subscription.ok) return subscription;
    const currentPlan = await loadPlan(this.deps.plans, subscription.value.planCode);
    if (!currentPlan.ok) return currentPlan;
    const scratch = Subscription.rehydrate(subscription.value.snapshot());
    const outcome = scratch.changePlan({
      currentPlan: currentPlan.value,
      newPlan: newPlan.value,
      immediate: parsed.value.immediate,
      now: ctx.clock.now(),
      actorId: ctx.actorId,
    });
    if (!outcome.ok) return outcome;
    return ok({
      kind: outcome.value.kind,
      effectiveAt: outcome.value.effectiveAt.toISOString(),
      proration: outcome.value.proration === null ? null : toProrationDto(outcome.value.proration),
      dueNow: outcome.value.invoice === null ? null : toMoneyDto(outcome.value.invoice.total),
    });
  }
}
