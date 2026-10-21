import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { GetUpgradePromptInputSchema, type GetUpgradePromptInput } from '../contracts/inputs';
import { toUpgradePromptDto } from '../contracts/mappers';
import { type UpgradePromptDto } from '../contracts/schemas';
import { buildUpgradePrompt, effectivePlanCode } from '../domain/entitlements';
import { type PlanRepository, type SubscriptionRepository } from '../domain/ports';
import { requireMember } from './authorization';
import { loadPlan, parseInput } from './deps';

/**
 * The cheapest public plan that unlocks a feature or raises a limit, with what it adds and what the
 * upgrade costs now; null when nothing public unlocks it. Shown the moment a limit is hit.
 */
export class GetUpgradePromptQuery {
  constructor(
    private readonly deps: {
      readonly plans: PlanRepository;
      readonly subscriptions: SubscriptionRepository;
    },
  ) {}

  async execute(
    input: GetUpgradePromptInput,
    ctx: ActorContext,
  ): AsyncResult<UpgradePromptDto | null> {
    const parsed = parseInput(GetUpgradePromptInputSchema, input);
    if (!parsed.ok) return parsed;
    const org = requireMember(ctx);
    if (!org.ok) return org;
    const now = ctx.clock.now();
    const subscription = await this.deps.subscriptions.findByOrganization(org.value);
    if (!subscription.ok) return subscription;
    const props = subscription.value?.snapshot() ?? null;
    const currentPlan = await loadPlan(this.deps.plans, effectivePlanCode(props, now));
    if (!currentPlan.ok) return currentPlan;
    const plans = await this.deps.plans.listPublic();
    if (!plans.ok) return plans;
    const prompt = buildUpgradePrompt({
      plans: plans.value,
      currentPlan: currentPlan.value,
      subscription: props,
      target: parsed.value,
      now,
    });
    return ok(prompt === null ? null : toUpgradePromptDto(prompt));
  }
}
