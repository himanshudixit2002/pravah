import { decodeCursor, encodeCursor, ok, type AsyncResult, type Page } from '@pravah/kernel';
import { type StockMovement } from '../../domain/movement';
import { type MovementRepository } from '../../domain/ports';
import { type MovementQuery } from '../../domain/read-models';
import { call, type InventoryClientLike } from './client';
import { MovementJson, pageJson, toMovement } from './results';

/** The ledger through `inventory_list_movements` (keyset on exact `(occurred_at, id)`). */
export class SupabaseMovementRepository implements MovementRepository {
  constructor(private readonly client: InventoryClientLike) {}

  async list(query: MovementQuery): AsyncResult<Page<StockMovement>> {
    const filters = {
      ...(query.locationId === null ? {} : { locationId: query.locationId }),
      ...(query.variantId === null ? {} : { variantId: query.variantId }),
      ...(query.type === null ? {} : { type: query.type }),
      ...(query.reference === null
        ? {}
        : { referenceType: query.reference.type, referenceId: query.reference.id }),
      ...(query.batchId === null ? {} : { batchId: query.batchId }),
      ...(query.from === null ? {} : { from: query.from.toISOString() }),
      ...(query.to === null ? {} : { to: query.to.toISOString() }),
    };
    const result = await call(
      this.client,
      'inventory_list_movements',
      {
        p_org: query.organizationId,
        p_filters: filters,
        p_limit: query.page.limit,
        p_cursor: query.page.cursor === undefined ? null : decodeCursor(query.page.cursor),
      },
      pageJson(MovementJson),
    );
    if (!result.ok) return result;
    return ok({
      items: result.value.items.map(toMovement),
      nextCursor: result.value.nextCursor === null ? null : encodeCursor(result.value.nextCursor),
    });
  }
}
