import { err, ok, requirePlatformAdmin, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { AdminUpdatePlanInputSchema, type AdminUpdatePlanInput } from '../contracts/inputs';
import { toPlanDto } from '../contracts/mappers';
import { type PlanDto } from '../contracts/schemas';
import { BillingErrors } from '../domain/errors';
import { createPlan } from '../domain/plan';
import { type PlanRepository } from '../domain/ports';
import { parseInput } from './deps';

/**
 * Platform admin creates or edits a plan (prices, trial, features, limits). Organizations on the plan
 * see the change within the entitlement cache TTL; no deploy needed.
 */
export class AdminUpdatePlanUseCase {
  constructor(private readonly plans: PlanRepository) {}

  async execute(input: AdminUpdatePlanInput, ctx: ActorContext): AsyncResult<PlanDto> {
    const parsed = parseInput(AdminUpdatePlanInputSchema, input);
    if (!parsed.ok) return parsed;
    const allowed = requirePlatformAdmin(ctx);
    if (!allowed.ok) return allowed;
    const { priceMonth, priceYear, expectedVersion, ...rest } = parsed.value;
    if (priceYear.currency !== priceMonth.currency) {
      return err(
        BillingErrors.InvalidPlan({ issues: ['price: month and year currencies differ'] }),
      );
    }
    const plan = createPlan({
      ...rest,
      priceMonthMinor: BigInt(priceMonth.amount),
      priceYearMinor: BigInt(priceYear.amount),
      currency: priceMonth.currency,
      version: expectedVersion ?? 1,
    });
    if (!plan.ok) return plan;
    const saved = await this.plans.save(plan.value, expectedVersion);
    if (!saved.ok) return saved;
    return ok(toPlanDto(saved.value));
  }
}
