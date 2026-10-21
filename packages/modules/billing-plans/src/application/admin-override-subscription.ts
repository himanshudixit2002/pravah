import {
  asId,
  ok,
  requirePlatformAdmin,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import {
  AdminOverrideSubscriptionInputSchema,
  type AdminOverrideSubscriptionInput,
} from '../contracts/inputs';
import { toSubscriptionDto } from '../contracts/mappers';
import { type SubscriptionDto } from '../contracts/schemas';
import { type PlanRepository, type SubscriptionRepository } from '../domain/ports';
import { loadPlan, parseInput } from './deps';

/** Platform admin puts an organization on a plan (complimentary, any status) with a recorded reason. */
export class AdminOverrideSubscriptionUseCase {
  constructor(
    private readonly deps: {
      readonly plans: PlanRepository;
      readonly subscriptions: SubscriptionRepository;
    },
  ) {}

  async execute(
    input: AdminOverrideSubscriptionInput,
    ctx: ActorContext,
  ): AsyncResult<SubscriptionDto> {
    const parsed = parseInput(AdminOverrideSubscriptionInputSchema, input);
    if (!parsed.ok) return parsed;
    const allowed = requirePlatformAdmin(ctx);
    if (!allowed.ok) return allowed;
    const plan = await loadPlan(this.deps.plans, parsed.value.planCode);
    if (!plan.ok) return plan;
    const result = await this.deps.subscriptions.adminOverride({
      organizationId: asId<'OrganizationId'>(parsed.value.organizationId),
      planCode: plan.value.code,
      reason: parsed.value.reason,
      billingCycle: parsed.value.billingCycle,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    if (!result.ok) return result;
    return ok(toSubscriptionDto(result.value.subscription.snapshot()));
  }
}
