import { ok, type AsyncResult, type Page } from '@pravah/kernel';
import { type StockMovement } from '../../domain/movement';
import { type MovementRepository } from '../../domain/ports';
import { type MovementQuery } from '../../domain/read-models';
import { sameReference } from '../../domain/references';
import { type InMemoryInventoryDatabase } from './database';
import { inScope, keysetPage } from './views';

/** Newest first; the key inverts time and id so the keyset helper can page ascending. */
const keyOf = (m: StockMovement) => [
  String(9e15 - m.occurredAt.getTime()).padStart(16, '0'),
  [...m.id].map((c) => (/[0-9a-f]/.test(c) ? (15 - parseInt(c, 16)).toString(16) : c)).join(''),
];

export class InMemoryMovementRepository implements MovementRepository {
  constructor(private readonly db: InMemoryInventoryDatabase) {}

  list(query: MovementQuery): AsyncResult<Page<StockMovement>> {
    const rows = this.db.movements
      .filter(
        (m) =>
          m.organizationId === query.organizationId &&
          inScope(query.branchIds, m.locationId) &&
          (query.locationId === null || m.locationId === query.locationId) &&
          (query.variantId === null || m.variantId === query.variantId) &&
          (query.type === null || m.type === query.type) &&
          (query.reference === null || sameReference(m.reference, query.reference)) &&
          (query.batchId === null || m.batchId === query.batchId) &&
          (query.from === null || m.occurredAt >= query.from) &&
          (query.to === null || m.occurredAt <= query.to),
      )
      .map((m) => ({ m, key: keyOf(m) }))
      .sort((a, b) =>
        a.key.join('|') < b.key.join('|') ? -1 : a.key.join('|') > b.key.join('|') ? 1 : 0,
      )
      .map(({ m }) => m);
    return Promise.resolve(ok(keysetPage(rows, query.page, keyOf)));
  }
}
