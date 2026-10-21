import {
  asId,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { StartSubscriptionInputSchema, type StartSubscriptionInput } from '../contracts/inputs';
import { toBillingInvoiceDto } from '../contracts/mappers';
import { type BillingInvoiceDto, type SubscriptionViewDto } from '../contracts/schemas';
import { BillingErrors } from '../domain/errors';
import { type PlanRepository, type SubscriptionRepository } from '../domain/ports';
import { isUntouchedStart } from '../domain/subscription-props';
import { isTerminalStatus } from '../domain/subscription-status';
import { requireBillingManager, resolveOrganization } from './authorization';
import { loadSelectablePlan, parseInput } from './deps';
import { subscriptionView } from './get-subscription';

export interface StartSubscriptionOutput {
  readonly view: SubscriptionViewDto;
  readonly invoice: BillingInvoiceDto | null;
  /** False when an equivalent subscription already existed and was returned unchanged. */
  readonly created: boolean;
}

/**
 * Registration: the chosen plan starts now, optionally after a trial of a higher tier. The
 * OrganizationCreated handler may race the sign-up flow in either order, so calling it again with the
 * same plan and no trial is idempotent, and a trial requested for an untouched first start on the same
 * plan turns that start into the trial. Any other request against a live subscription must go through
 * ChangePlan.
 */
export class StartSubscriptionUseCase {
  constructor(
    private readonly deps: {
      readonly plans: PlanRepository;
      readonly subscriptions: SubscriptionRepository;
    },
  ) {}

  async execute(
    input: StartSubscriptionInput,
    ctx: ActorContext,
  ): AsyncResult<StartSubscriptionOutput> {
    const parsed = parseInput(StartSubscriptionInputSchema, input);
    if (!parsed.ok) return parsed;
    const org = resolveOrganization(
      ctx,
      parsed.value.organizationId === undefined
        ? null
        : asId<'OrganizationId'>(parsed.value.organizationId),
    );
    if (!org.ok) return org;
    const allowed = requireBillingManager(ctx);
    if (!allowed.ok) return allowed;
    const plan = await loadSelectablePlan(this.deps.plans, parsed.value.planCode, ctx);
    if (!plan.ok) return plan;
    const trialCode = parsed.value.trialPlanCode ?? null;
    if (trialCode !== null) {
      // The same visibility rule as the chosen plan: a hidden or retired plan is no trial offer either.
      const trialPlan = await loadSelectablePlan(this.deps.plans, trialCode, ctx);
      if (!trialPlan.ok) return trialPlan;
    }
    const existing = await this.deps.subscriptions.findByOrganization(org.value);
    if (!existing.ok) return existing;
    if (existing.value !== null && !isTerminalStatus(existing.value.status)) {
      const samePlan = existing.value.planCode === plan.value.code;
      if (samePlan && trialCode === null) return this.unchanged(org.value, ctx);
      // The handler won the race: only an untouched first start on the same plan may still become the
      // requested trial (the repository re-checks and voids the first-period invoice).
      if (!(samePlan && isUntouchedStart(existing.value.snapshot()))) {
        return err(BillingErrors.SubscriptionExists({ status: existing.value.status }));
      }
    }
    const started = await this.deps.subscriptions.start({
      organizationId: org.value,
      planCode: plan.value.code,
      trialPlanCode: trialCode,
      billingCycle: parsed.value.billingCycle,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    if (!started.ok) return started;
    const view = await subscriptionView(this.deps, org.value, ctx.clock.now());
    if (!view.ok) return view;
    return ok({
      view: view.value,
      invoice: started.value.invoice === null ? null : toBillingInvoiceDto(started.value.invoice),
      created: true,
    });
  }

  private async unchanged(
    organizationId: OrganizationId,
    ctx: ActorContext,
  ): AsyncResult<StartSubscriptionOutput> {
    const view = await subscriptionView(this.deps, organizationId, ctx.clock.now());
    if (!view.ok) return view;
    return ok({ view: view.value, invoice: null, created: false });
  }
}
