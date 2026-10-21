import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok, type Clock } from '@pravah/kernel';
import { FALLBACK_PLAN_CODE } from '../../domain/default-plans';
import { type SubscriptionRepository } from '../../domain/ports';
import { systemContext } from '../authorization';
import { type StartSubscriptionUseCase } from '../start-subscription';

/**
 * Safety net for registration: the sign-up flow calls StartSubscription itself (with the trial choice);
 * this handler makes sure an organization never exists without a subscription. A plan code the event
 * carries that is unknown or not public falls back to the free plan.
 */
export function createOrganizationCreatedHandler(deps: {
  readonly subscriptions: SubscriptionRepository;
  readonly startSubscription: StartSubscriptionUseCase;
  readonly clock: Clock;
}): EventHandler<'OrganizationCreated'> {
  return defineHandler({
    name: 'billing-plans.ensure-subscription',
    event: 'OrganizationCreated',
    async handle(event, context) {
      const organizationId = asId<'OrganizationId'>(event.payload.organizationId);
      const existing = await deps.subscriptions.findByOrganization(organizationId);
      if (!existing.ok) return existing;
      if (existing.value !== null) return ok();
      const ctx = systemContext({
        organizationId,
        actorId: asId<'UserId'>(event.payload.ownerUserId),
        correlationId: event.correlationId,
        clock: deps.clock,
        logger: context.logger,
      });
      const started = await deps.startSubscription.execute(
        { planCode: event.payload.planCode },
        ctx,
      );
      if (started.ok) return ok();
      const unknownPlan =
        started.error.code === 'BILLING_PLAN_NOT_FOUND' ||
        started.error.code === 'BILLING_PLAN_NOT_PUBLIC';
      if (!unknownPlan) return started;
      context.logger.warn('unknown plan at registration; using the free plan', {
        organizationId,
        planCode: event.payload.planCode,
      });
      const fallback = await deps.startSubscription.execute({ planCode: FALLBACK_PLAN_CODE }, ctx);
      return fallback.ok ? ok() : fallback;
    },
  });
}
