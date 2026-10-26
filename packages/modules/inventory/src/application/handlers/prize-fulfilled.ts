import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok, type AsyncResult } from '@pravah/kernel';
import { QUANTITY_FACTOR } from '../../domain/scaled';
import { type InventoryDeps } from '../deps';
import { metaFromEvent } from '../meta';
import { issueStock } from '../stock-service';
import { orgOf } from './shared';

type Deps = Pick<InventoryDeps, 'stock' | 'publisher' | 'ids' | 'clock'>;

/**
 * A prize handed over from stock (`costSource` inventory) issues one unit of the product's default
 * variant from the default branch, keyed by the winner (one fulfilment per winner). Accounting
 * expenses prizes through `PrizeFulfilled`, so the `InventoryIssued` it causes (source `prize`)
 * posts no cost of goods sold.
 */
export function prizeFulfilledHandler(deps: Deps): EventHandler<'PrizeFulfilled'> {
  return defineHandler({
    name: 'inventory.onPrizeFulfilled',
    event: 'PrizeFulfilled',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      if (p.costSource !== 'inventory' || p.productId === null) return ok();
      const outcome = await issueStock(
        deps,
        {
          organizationId: orgOf(p.organizationId),
          locationId: null,
          reference: { type: 'prize', id: p.winnerId },
          lines: [
            {
              variantId: null,
              productId: asId<'ProductId'>(p.productId),
              quantity: QUANTITY_FACTOR,
              batchId: null,
              serialNumbers: [],
            },
          ],
          allowNegative: null,
        },
        metaFromEvent(event, deps.clock),
      );
      return outcome.ok ? ok() : outcome;
    },
  });
}
