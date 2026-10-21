import { defineHandler } from '@pravah/events';
import { done, membersWith, orgId, tracing, type HandlerDeps } from './support';

/** Members who can see stock get a (digested) heads-up per product. */
export function createStockLowHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.stock-low',
    event: 'StockLow',
    async handle(event) {
      const p = event.payload;
      const members = await membersWith(deps, p.organizationId, 'inventory.view');
      if (!members.ok) return members;
      return done(
        await deps.service.notify({
          templateKey: 'stock.low',
          params: {
            organizationId: p.organizationId,
            productId: p.productId,
            variantId: p.variantId,
            productName: null,
            quantityOnHand: p.quantityOnHand,
            reorderLevel: p.reorderLevel,
          },
          userIds: members.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: `stock.low:${p.locationId}:${p.productId}:${p.variantId ?? 'base'}`,
          ...tracing(event),
        }),
      );
    },
  });
}

export function createInvoiceOverdueHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.invoice-overdue',
    event: 'InvoiceOverdue',
    async handle(event) {
      const p = event.payload;
      const members = await membersWith(deps, p.organizationId, 'invoice.view');
      if (!members.ok) return members;
      return done(
        await deps.service.notify({
          templateKey: 'invoice.overdue',
          params: {
            organizationId: p.organizationId,
            invoiceId: p.invoiceId,
            invoiceNumber: null,
            outstanding: p.outstanding,
            dueAt: p.dueAt,
          },
          userIds: members.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: `invoice.overdue:${p.invoiceId}`,
          ...tracing(event),
        }),
      );
    },
  });
}

export function createInvoicePaymentRecordedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.invoice-payment-recorded',
    event: 'InvoicePaymentRecorded',
    async handle(event) {
      const p = event.payload;
      const members = await membersWith(deps, p.organizationId, 'invoice.view');
      if (!members.ok) return members;
      return done(
        await deps.service.notify({
          templateKey: 'payment.received',
          params: {
            organizationId: p.organizationId,
            invoiceId: p.invoiceId,
            amount: p.amount,
            method: p.method,
            remaining: p.remaining,
          },
          userIds: members.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: `payment.received:${p.paymentId}`,
          ...tracing(event),
        }),
      );
    },
  });
}

/** Only people who can change the plan are told it is full. */
export function createPlanLimitReachedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.plan-limit-reached',
    event: 'PlanLimitReached',
    async handle(event) {
      const p = event.payload;
      const members = await membersWith(deps, p.organizationId, 'billing.manage');
      if (!members.ok) return members;
      return done(
        await deps.service.notify({
          templateKey: 'plan.limit_reached',
          params: {
            organizationId: p.organizationId,
            limitKey: p.limitKey,
            limit: p.limit,
            used: p.used,
          },
          userIds: members.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: `plan.limit_reached:${p.limitKey}`,
          ...tracing(event),
        }),
      );
    },
  });
}
