import { err, ok, type AsyncResult, type OrganizationId, type Page } from '@pravah/kernel';
import { PurchasingErrors } from '../../domain/errors';
import { goodsReceivedEvent } from '../../domain/events';
import { matchReceiptToOrder, type GoodsReceiptProps } from '../../domain/goods-receipt';
import {
  type GoodsReceiptRepository,
  type ReceiptLineView,
  type ReceiptListQuery,
  type RecordedReceipt,
  type WriteMeta,
} from '../../domain/ports';
import { receiveAgainstOrder, type PurchaseOrderProps } from '../../domain/purchase-order';
import { DOCUMENT_SERIES, type GoodsReceiptId, type GoodsReceiptLineId } from '../../domain/types';
import { keysetPage, type InMemoryPurchasingDatabase } from './database';

const SCOPE = 'purchasing.receive_goods';

/** Mirrors `purchasing_receive_goods`: order booking, numbering, stock in, `GoodsReceived`. */
export class InMemoryGoodsReceiptRepository implements GoodsReceiptRepository {
  constructor(private readonly db: InMemoryPurchasingDatabase) {}

  async record(receipt: GoodsReceiptProps, meta: WriteMeta): AsyncResult<RecordedReceipt> {
    const replay = this.db.recall<RecordedReceipt>(receipt.organizationId, SCOPE, meta);
    if (replay !== undefined) return ok(replay);
    const vendor = this.db.vendors.get(receipt.vendorId);
    if (vendor?.organizationId !== receipt.organizationId)
      return err(PurchasingErrors.VendorNotFound({ vendorId: receipt.vendorId }));
    let order: PurchaseOrderProps | null = null;
    if (receipt.purchaseOrderId !== null) {
      const stored = this.db.purchaseOrders.get(receipt.purchaseOrderId);
      if (stored?.organizationId !== receipt.organizationId)
        return err(
          PurchasingErrors.PurchaseOrderNotFound({ purchaseOrderId: receipt.purchaseOrderId }),
        );
      order = stored;
    }
    const against = matchReceiptToOrder(receipt, order);
    if (!against.ok) return against;
    let booked: PurchaseOrderProps | null = null;
    if (order !== null) {
      const next = receiveAgainstOrder(order, against.value, meta.at);
      if (!next.ok) return next;
      booked = { ...next.value, version: order.version + 1 };
    }
    const moved = await this.db.inventory.receive(
      receipt.organizationId,
      receipt.id,
      receipt.lines.map((l) => ({
        productId: l.productId,
        variantId: l.variantId,
        locationId: receipt.locationId,
        quantity: l.quantity,
        unitCost: l.unitCost,
        batchNumber: l.batch?.batchNumber ?? null,
        expiryDate: l.batch?.expiryDate ?? null,
        manufacturedDate: l.batch?.manufacturedDate ?? null,
      })),
      meta,
    );
    if (!moved.ok) return moved;
    const recorded: GoodsReceiptProps = {
      ...receipt,
      number: this.db.nextNumber(
        receipt.organizationId,
        DOCUMENT_SERIES.goodsReceipt,
        receipt.receivedAt,
      ),
    };
    this.db.receipts.set(recorded.id, recorded);
    if (booked !== null) this.db.purchaseOrders.set(booked.id, booked);
    await this.db.publish(recorded.organizationId, [goodsReceivedEvent(recorded)], meta);
    return ok(
      this.db.remember(receipt.organizationId, SCOPE, meta, { receipt: recorded, order: booked }),
    );
  }

  findById(
    organizationId: OrganizationId,
    id: GoodsReceiptId,
  ): AsyncResult<GoodsReceiptProps | null> {
    const receipt = this.db.receipts.get(id);
    return Promise.resolve(ok(receipt?.organizationId === organizationId ? receipt : null));
  }

  findLines(
    organizationId: OrganizationId,
    lineIds: readonly GoodsReceiptLineId[],
  ): AsyncResult<readonly ReceiptLineView[]> {
    const wanted = new Set<string>(lineIds);
    const views: ReceiptLineView[] = [];
    for (const receipt of this.db.receipts.values()) {
      if (receipt.organizationId !== organizationId) continue;
      for (const line of receipt.lines) {
        if (!wanted.has(line.id)) continue;
        views.push({
          receiptId: receipt.id,
          receiptNumber: receipt.number ?? '',
          vendorId: receipt.vendorId,
          locationId: receipt.locationId,
          line,
        });
      }
    }
    return Promise.resolve(ok(views));
  }

  list(query: ReceiptListQuery): AsyncResult<Page<GoodsReceiptProps>> {
    const rows = [...this.db.receipts.values()].filter(
      (r) =>
        r.organizationId === query.organizationId &&
        (query.vendorId === null || r.vendorId === query.vendorId) &&
        (query.purchaseOrderId === null || r.purchaseOrderId === query.purchaseOrderId),
    );
    return Promise.resolve(
      ok(
        keysetPage(
          rows,
          (r) => [r.receivedAt.toISOString(), r.id],
          'desc',
          query.limit,
          query.cursor,
        ),
      ),
    );
  }
}
