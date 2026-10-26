import { err, ok, type AsyncResult, type OrganizationId, type Page } from '@pravah/kernel';
import { PurchasingErrors } from '../../domain/errors';
import {
  type PurchaseOrderListQuery,
  type PurchaseOrderRepository,
  type WriteMeta,
} from '../../domain/ports';
import { type PurchaseOrderProps } from '../../domain/purchase-order';
import { DOCUMENT_SERIES, type PurchaseOrderId } from '../../domain/types';
import { keysetPage, sameVersion, type InMemoryPurchasingDatabase } from './database';

const CREATE_SCOPE = 'purchasing.create_purchase_order';

export class InMemoryPurchaseOrderRepository implements PurchaseOrderRepository {
  constructor(private readonly db: InMemoryPurchasingDatabase) {}

  create(order: PurchaseOrderProps, meta: WriteMeta): AsyncResult<PurchaseOrderProps> {
    const replay = this.db.recall<PurchaseOrderProps>(order.organizationId, CREATE_SCOPE, meta);
    if (replay !== undefined) return Promise.resolve(ok(replay));
    const created = {
      ...order,
      number: this.db.nextNumber(
        order.organizationId,
        DOCUMENT_SERIES.purchaseOrder,
        order.orderedAt,
      ),
    };
    this.db.purchaseOrders.set(created.id, created);
    return Promise.resolve(ok(this.db.remember(order.organizationId, CREATE_SCOPE, meta, created)));
  }

  save(order: PurchaseOrderProps, _meta: WriteMeta): AsyncResult<PurchaseOrderProps> {
    const stored = this.db.purchaseOrders.get(order.id);
    if (stored?.organizationId !== order.organizationId)
      return Promise.resolve(
        err(PurchasingErrors.PurchaseOrderNotFound({ purchaseOrderId: order.id })),
      );
    const fresh = sameVersion(stored, order, 'purchase order');
    if (!fresh.ok) return Promise.resolve(fresh);
    // Received quantities only move through goods receipts (`purchasing_receive_goods`).
    const saved = {
      ...order,
      number: stored.number,
      lines: stored.status === 'draft' ? order.lines : stored.lines,
      version: stored.version + 1,
    };
    this.db.purchaseOrders.set(saved.id, saved);
    return Promise.resolve(ok(saved));
  }

  findById(
    organizationId: OrganizationId,
    id: PurchaseOrderId,
  ): AsyncResult<PurchaseOrderProps | null> {
    const order = this.db.purchaseOrders.get(id);
    return Promise.resolve(ok(order?.organizationId === organizationId ? order : null));
  }

  list(query: PurchaseOrderListQuery): AsyncResult<Page<PurchaseOrderProps>> {
    const rows = [...this.db.purchaseOrders.values()].filter(
      (o) =>
        o.organizationId === query.organizationId &&
        (query.statuses === null || query.statuses.includes(o.status)) &&
        (query.vendorId === null || o.vendorId === query.vendorId),
    );
    return Promise.resolve(
      ok(
        keysetPage(
          rows,
          (o) => [o.orderedAt.toISOString(), o.id],
          'desc',
          query.limit,
          query.cursor,
        ),
      ),
    );
  }
}
