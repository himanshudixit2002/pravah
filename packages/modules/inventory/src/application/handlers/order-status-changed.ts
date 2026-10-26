import { defineHandler, type EventHandler } from '@pravah/events';
import { ok, type AsyncResult } from '@pravah/kernel';
import { type InventoryDeps } from '../deps';
import { metaFromEvent } from '../meta';
import { issueStock } from '../stock-service';
import { orgOf } from './shared';

type Deps = Pick<InventoryDeps, 'stock' | 'publisher' | 'ids' | 'clock'>;

/**
 * Order lifecycle → stock: confirmed reserves the staged lines, cancelled releases them, delivered
 * without an invoice issues what was reserved (consuming the reservation), delivered with an
 * invoice releases the reservation because the invoice issued the stock. The orders module calls
 * the same SQL functions inside `orders_transition`; every step here is idempotent.
 */
export function orderStatusChangedHandler(deps: Deps): EventHandler<'OrderStatusChanged'> {
  return defineHandler({
    name: 'inventory.onOrderStatusChanged',
    event: 'OrderStatusChanged',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      const organizationId = orgOf(p.organizationId);
      const reference = { type: 'order' as const, id: p.orderId };
      const meta = metaFromEvent(event, deps.clock);
      switch (p.toStatus) {
        case 'confirmed': {
          const reserved = await deps.stock.reserve(
            { organizationId, locationId: null, reference, lines: null, allowNegative: null },
            meta,
          );
          return reserved.ok ? ok() : reserved;
        }
        case 'cancelled': {
          const released = await deps.stock.release({ organizationId, reference }, meta);
          return released.ok ? ok() : released;
        }
        case 'delivered': {
          if (p.invoiceId !== null) {
            const released = await deps.stock.release({ organizationId, reference }, meta);
            return released.ok ? ok() : released;
          }
          const issued = await issueStock(
            deps,
            { organizationId, locationId: null, reference, lines: null, allowNegative: null },
            meta,
          );
          return issued.ok ? ok() : issued;
        }
        case 'placed':
        case 'packed':
        case 'shipped':
        case 'out_for_delivery':
        case 'returned':
          return ok();
      }
    },
  });
}
