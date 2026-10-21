import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { ChangePlanInputSchema, type ChangePlanInput } from '../contracts/inputs';
import { toBillingInvoiceDto, toProrationDto, toSubscriptionDto } from '../contracts/mappers';
import { type PlanChangeResultDto } from '../contracts/schemas';
import { type PlanRepository, type SubscriptionRepository } from '../domain/ports';
import { requireBillingManager, resolveOrganization } from './authorization';
import { loadSelectablePlan, loadSubscription, parseInput } from './deps';

/**
 * Upgrades apply now with a prorated invoice; downgrades wait for the period end unless `immediate`.
 * The repository (SQL function in production) applies the same domain rules atomically.
 */
export class ChangePlanUseCase {
  constructor(
    private readonly deps: {
      readonly plans: PlanRepository;
      readonly subscriptions: SubscriptionRepository;
    },
  ) {}

  async execute(input: ChangePlanInput, ctx: ActorContext): AsyncResult<PlanChangeResultDto> {
    const parsed = parseInput(ChangePlanInputSchema, input);
    if (!parsed.ok) return parsed;
    const org = resolveOrganization(ctx, null);
    if (!org.ok) return org;
    const allowed = requireBillingManager(ctx);
    if (!allowed.ok) return allowed;
    const plan = await loadSelectablePlan(this.deps.plans, parsed.value.planCode, ctx);
    if (!plan.ok) return plan;
    const subscription = await loadSubscription(this.deps.subscriptions, org.value);
    if (!subscription.ok) return subscription;
    const result = await this.deps.subscriptions.changePlan({
      organizationId: org.value,
      planCode: plan.value.code,
      immediate: parsed.value.immediate,
      expectedVersion: parsed.value.expectedVersion ?? subscription.value.version,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    if (!result.ok) return result;
    return ok({
      kind: result.value.kind,
      subscription: toSubscriptionDto(result.value.subscription.snapshot()),
      proration: result.value.proration === null ? null : toProrationDto(result.value.proration),
      invoice: result.value.invoice === null ? null : toBillingInvoiceDto(result.value.invoice),
    });
  }
}
