import { defineHandler, type EventHandler } from '@pravah/events';
import { ok, type AsyncResult } from '@pravah/kernel';
import { type InflowLine } from '../../domain/operations';
import { type InventoryDeps } from '../deps';
import { costOf } from '../mappers';
import { metaFromEvent } from '../meta';
import { receiveStock } from '../stock-service';
import { itemOf, locationOf, orgOf } from './shared';

type Deps = Pick<InventoryDeps, 'stock' | 'publisher' | 'ids' | 'clock'>;

/**
 * Purchasing's goods receipt puts stock in at the receipt cost. Purchasing also calls
 * `inventory_receive` inside its own receipt function, so this is usually a replay (no-op): the
 * receipt id is the idempotency key either way.
 */
export function goodsReceivedHandler(deps: Deps): EventHandler<'GoodsReceived'> {
  return defineHandler({
    name: 'inventory.onGoodsReceived',
    event: 'GoodsReceived',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      const lines: InflowLine[] = [];
      for (const line of p.lines) {
        const cost = costOf(line.unitCost);
        if (!cost.ok) return cost;
        lines.push({
          variantId: line.variantId === null ? null : (itemOf(line)?.variantId ?? null),
          productId: line.variantId === null ? (itemOf(line)?.productId ?? null) : null,
          quantity: BigInt(line.quantity.scaled),
          unitCost: cost.value,
          batchId: null,
          batch: null,
          serialNumbers: [],
        });
      }
      const outcome = await receiveStock(
        deps,
        {
          organizationId: orgOf(p.organizationId),
          locationId: locationOf(p.locationId),
          reference: { type: 'goods_receipt', id: p.receiptId },
          lines,
          receivedAt: new Date(p.receivedAt),
        },
        metaFromEvent(event, deps.clock),
      );
      return outcome.ok ? ok() : outcome;
    },
  });
}
