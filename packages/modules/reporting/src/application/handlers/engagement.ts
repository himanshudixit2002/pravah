import { defineHandler, type EventHandler } from '@pravah/events';
import { asId } from '@pravah/kernel';
import { dayOf } from '../../domain/calendar';
import { type ClaimChange } from '../../domain/claims';
import { handlerName, organizationOf, settle, type HandlerDeps } from './support';

function claimHandler<N extends 'ClaimSubmitted' | 'ClaimApproved' | 'ClaimRejected'>(
  deps: HandlerDeps,
  name: N,
  toChange: (event: Parameters<EventHandler<N>['handle']>[0]) => ClaimChange,
): EventHandler<N> {
  return defineHandler({
    name: handlerName(name),
    event: name,
    async handle(event, context) {
      return settle(await deps.growth.applyClaim(event.id, toChange(event)), context, event);
    },
  });
}

/** Claims feed the review queue ("tasks and alerts") and the campaign funnel counters. */
export function onClaimSubmitted(deps: HandlerDeps): EventHandler<'ClaimSubmitted'> {
  return claimHandler(deps, 'ClaimSubmitted', ({ payload: p }) => ({
    kind: 'submitted',
    organizationId: organizationOf(p.organizationId),
    claimId: p.claimId,
    campaignId: p.campaignId,
    customerId: asId<'CustomerId'>(p.customerId),
    requiresReview: p.requiresReview,
    at: new Date(p.submittedAt),
  }));
}

export function onClaimApproved(deps: HandlerDeps): EventHandler<'ClaimApproved'> {
  return claimHandler(deps, 'ClaimApproved', ({ payload: p }) => ({
    kind: 'approved',
    organizationId: organizationOf(p.organizationId),
    claimId: p.claimId,
    campaignId: p.campaignId,
    customerId: asId<'CustomerId'>(p.customerId),
    requiresReview: null,
    at: new Date(p.approvedAt),
  }));
}

export function onClaimRejected(deps: HandlerDeps): EventHandler<'ClaimRejected'> {
  return claimHandler(deps, 'ClaimRejected', ({ payload: p }) => ({
    kind: 'rejected',
    organizationId: organizationOf(p.organizationId),
    claimId: p.claimId,
    campaignId: p.campaignId,
    customerId: asId<'CustomerId'>(p.customerId),
    requiresReview: null,
    at: new Date(p.rejectedAt),
  }));
}

export function onDrawScheduled(deps: HandlerDeps): EventHandler<'DrawScheduled'> {
  return defineHandler({
    name: handlerName('DrawScheduled'),
    event: 'DrawScheduled',
    async handle(event, context) {
      const p = event.payload;
      const outcome = await deps.growth.applyDraw(event.id, {
        kind: 'scheduled',
        organizationId: organizationOf(p.organizationId),
        drawId: p.drawId,
        campaignId: p.campaignId,
        scheduledAt: new Date(p.scheduledAt),
        at: new Date(event.occurredAt),
      });
      return settle(outcome, context, event);
    },
  });
}

/** The authoritative entry count and the winners (alternates excluded). */
export function onDrawCompleted(deps: HandlerDeps): EventHandler<'DrawCompleted'> {
  return defineHandler({
    name: handlerName('DrawCompleted'),
    event: 'DrawCompleted',
    async handle(event, context) {
      const p = event.payload;
      const outcome = await deps.growth.applyDraw(event.id, {
        kind: 'completed',
        organizationId: organizationOf(p.organizationId),
        drawId: p.drawId,
        campaignId: p.campaignId,
        completedAt: new Date(p.completedAt),
        entryCount: p.entryCount,
        winnerCount: p.winners.filter((winner) => !winner.isAlternate).length,
      });
      return settle(outcome, context, event);
    },
  });
}

// -----------------------------------------------------------------------------------------------
// Orders
// -----------------------------------------------------------------------------------------------

/** Counts the order once on its day and branch, and opens it in "tasks and alerts". */
export function onOrderPlaced(deps: HandlerDeps): EventHandler<'OrderPlaced'> {
  return defineHandler({
    name: handlerName('OrderPlaced'),
    event: 'OrderPlaced',
    async handle(event, context) {
      const p = event.payload;
      const outcome = await deps.sales.applyOrder(event.id, {
        organizationId: organizationOf(p.organizationId),
        orderId: p.orderId,
        customerId: asId<'CustomerId'>(p.customerId),
        status: 'placed',
        at: new Date(p.placedAt),
        placement: {
          branchId: p.branchId === null ? null : asId<'BranchId'>(p.branchId),
          day: dayOf(deps.calendar, p.placedAt),
          total: BigInt(p.total.amount),
          currency: p.total.currency,
        },
      });
      return settle(outcome, context, event);
    },
  });
}

export function onOrderStatusChanged(deps: HandlerDeps): EventHandler<'OrderStatusChanged'> {
  return defineHandler({
    name: handlerName('OrderStatusChanged'),
    event: 'OrderStatusChanged',
    async handle(event, context) {
      const p = event.payload;
      const outcome = await deps.sales.applyOrder(event.id, {
        organizationId: organizationOf(p.organizationId),
        orderId: p.orderId,
        customerId: asId<'CustomerId'>(p.customerId),
        status: p.toStatus,
        at: new Date(p.at),
        placement: null,
      });
      return settle(outcome, context, event);
    },
  });
}
