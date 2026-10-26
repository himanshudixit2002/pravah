import { defineHandler, type EventHandler } from '@pravah/events';
import { dayOf, todayIn } from '../../domain/calendar';
import { platformDelta, subscriptionMrr } from '../../domain/platform';
import { handlerName, organizationOf, settle, type HandlerDeps } from './support';

/** MRR from the plan's price for the organization's billing cycle (billing-plans owns prices). */
export function onSubscriptionChanged(deps: HandlerDeps): EventHandler<'SubscriptionChanged'> {
  return defineHandler({
    name: handlerName('SubscriptionChanged'),
    event: 'SubscriptionChanged',
    async handle(event, context) {
      const p = event.payload;
      const organizationId = organizationOf(p.organizationId);
      const price = await deps.planPricing.priceOf(organizationId, p.toPlanCode);
      if (!price.ok) return price;
      const outcome = await deps.platform.applySubscription(
        event.id,
        {
          organizationId,
          planCode: p.toPlanCode,
          status: p.status,
          effectiveAt: new Date(p.effectiveAt),
          eventId: event.id,
          mrr: subscriptionMrr(p.status, price.value),
          currency: price.value?.amount.currency.code ?? deps.calendar.currency,
        },
        todayIn(deps.calendar, deps.clock),
      );
      return settle(outcome, context, event);
    },
  });
}

export function onOrganizationCreated(deps: HandlerDeps): EventHandler<'OrganizationCreated'> {
  return defineHandler({
    name: handlerName('OrganizationCreated'),
    event: 'OrganizationCreated',
    async handle(event, context) {
      const delta = platformDelta(dayOf(deps.calendar, event.occurredAt), { newOrgs: 1 });
      return settle(await deps.platform.applyPlatform(event.id, delta), context, event);
    },
  });
}

export function onUserRegistered(deps: HandlerDeps): EventHandler<'UserRegistered'> {
  return defineHandler({
    name: handlerName('UserRegistered'),
    event: 'UserRegistered',
    async handle(event, context) {
      const delta = platformDelta(dayOf(deps.calendar, event.occurredAt), { signups: 1 });
      return settle(await deps.platform.applyPlatform(event.id, delta), context, event);
    },
  });
}

/** When the business first recorded the customer: tells new from returning campaign participants. */
export function onCustomerCreated(deps: HandlerDeps): EventHandler<'CustomerCreated'> {
  return defineHandler({
    name: handlerName('CustomerCreated'),
    event: 'CustomerCreated',
    async handle(event, context) {
      const p = event.payload;
      const outcome = await deps.growth.applyCustomer(
        event.id,
        organizationOf(p.organizationId),
        p.customerId,
        new Date(event.occurredAt),
        dayOf(deps.calendar, event.occurredAt),
      );
      return settle(outcome, context, event);
    },
  });
}
