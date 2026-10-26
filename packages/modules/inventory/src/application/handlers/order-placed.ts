import { defineHandler, type EventHandler } from '@pravah/events';
import { ok, type AsyncResult } from '@pravah/kernel';
import { type ReserveLine } from '../../domain/operations';
import { type InventoryDeps } from '../deps';
import { metaFromEvent } from '../meta';
import { itemOf, locationOf, orgOf } from './shared';

type Deps = Pick<InventoryDeps, 'stock' | 'clock'>;

/**
 * Remembers what a storefront order needs (staged reservation lines) without holding stock:
 * `OrderStatusChanged` carries no lines, and stock is reserved only when the order is confirmed.
 */
export function orderPlacedHandler(deps: Deps): EventHandler<'OrderPlaced'> {
  return defineHandler({
    name: 'inventory.onOrderPlaced',
    event: 'OrderPlaced',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      const lines: ReserveLine[] = [];
      for (const line of p.lines) {
        const item = itemOf(line);
        if (item !== null) lines.push({ ...item, quantity: BigInt(line.quantity.scaled) });
      }
      if (lines.length === 0) return ok();
      const staged = await deps.stock.stageReservation(
        {
          organizationId: orgOf(p.organizationId),
          locationId: locationOf(p.branchId),
          reference: { type: 'order', id: p.orderId },
          lines,
        },
        metaFromEvent(event, deps.clock),
      );
      return staged.ok ? ok() : staged;
    },
  });
}
