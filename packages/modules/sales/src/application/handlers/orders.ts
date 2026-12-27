import { defineHandler, type EventHandler } from '@pravah/events';
import { CommonErrors, Money, Quantity, asId, err, isUnitCode, ok, type AsyncResult } from '@pravah/kernel';
import { type PendingOrderLine } from '../../domain/ports';
import { systemContext } from '../access';
import { CreateInvoiceFromOrderUseCase } from '../create-invoice-from-order';
import { type SalesDeps } from '../deps';

type Deps = ConstructorParameters<typeof CreateInvoiceFromOrderUseCase>[0] & Pick<SalesDeps, 'clock' | 'logger'>;

/**
 * Keeps a storefront order's lines (the `OrderPlaced` payload) until the order is delivered:
 * `OrderStatusChanged` carries no lines, and sales must not depend on the orders module.
 */
export function orderPlacedHandler(deps: Pick<SalesDeps, 'pendingOrders'>): EventHandler<'OrderPlaced'> {
  return defineHandler({
    name: 'sales.onOrderPlaced',
    event: 'OrderPlaced',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      const lines: PendingOrderLine[] = [];
      for (const l of p.lines) {
        const unit = l.quantity.unit;
        if (!isUnitCode(unit)) return err(CommonErrors.ValidationFailed({ field: 'quantity.unit', unit }));
        lines.push({
          productId: l.productId,
          variantId: l.variantId,
          quantity: Quantity.fromScaled(BigInt(l.quantity.scaled), unit),
          unitPrice: Money.fromJSON(l.unitPrice),
        });
      }
      const stored = await deps.pendingOrders.store({
        organizationId: asId<'OrganizationId'>(p.organizationId),
        orderId: p.orderId,
        orderNumber: p.orderNumber,
        customerId: asId<'CustomerId'>(p.customerId),
        branchId: p.branchId === null ? null : asId<'BranchId'>(p.branchId),
        lines,
        total: Money.fromJSON(p.total),
        placedAt: new Date(p.placedAt),
        invoiceId: null,
        payments: [],
      });
      return stored.ok ? ok() : stored;
    },
  });
}

/**
 * An order delivered without an invoice gets one (`CreateInvoiceFromOrder`, issued and settled by
 * any captured payment). If the order's lines have not arrived yet the handler fails, so the
 * worker retries it after `OrderPlaced` (delivery is at least once, not ordered).
 */
export function orderDeliveredHandler(deps: Deps): EventHandler<'OrderStatusChanged'> {
  const useCase = new CreateInvoiceFromOrderUseCase(deps);
  return defineHandler({
    name: 'sales.onOrderDelivered',
    event: 'OrderStatusChanged',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      if (p.toStatus !== 'delivered' || p.invoiceId !== null) return ok();
      const ctx = systemContext({
        organizationId: asId<'OrganizationId'>(p.organizationId),
        correlationId: event.correlationId,
        clock: deps.clock,
        logger: deps.logger,
      });
      const created = await useCase.execute({ orderId: p.orderId }, ctx);
      return created.ok ? ok() : created;
    },
  });
}
