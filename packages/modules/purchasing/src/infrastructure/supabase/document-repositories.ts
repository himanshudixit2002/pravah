import {
  decodeCursor,
  encodeCursor,
  ok,
  pageFromRows,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { z } from 'zod';
import { type GoodsReceiptProps } from '../../domain/goods-receipt';
import {
  type GoodsReceiptRepository,
  type PurchaseOrderListQuery,
  type PurchaseOrderRepository,
  type ReceiptLineView,
  type ReceiptListQuery,
  type RecordedReceipt,
  type WriteMeta,
} from '../../domain/ports';
import { type PurchaseOrderProps } from '../../domain/purchase-order';
import {
  type GoodsReceiptId,
  type GoodsReceiptLineId,
  type PurchaseOrderId,
} from '../../domain/types';
import {
  afterCursor,
  call,
  many,
  one,
  type PurchasingClientLike,
  type PurchasingFilterBuilder,
} from './client';
import {
  OrderRowSchema,
  ReceiptLineRowSchema,
  ReceiptRowSchema,
  orderPayload,
  receiptPayload,
  toPurchaseOrder,
  toReceipt,
  toReceiptLine,
} from './rows-orders';
import { Uuid } from './rows-common';

export const FUNCTIONS = {
  saveOrder: 'purchasing_save_purchase_order',
  receiveGoods: 'purchasing_receive_goods',
} as const;

const ORDER_SELECT = '*, lines:purchase_order_lines(*)';
const RECEIPT_SELECT = '*, lines:goods_receipt_lines(*)';

/** Applies a descending keyset on (column, id) and the page size. */
export function newestFirst(
  builder: PurchasingFilterBuilder,
  column: string,
  cursor: string | null,
  limit: number,
): PurchasingFilterBuilder {
  const after = cursor === null ? null : decodeCursor<[string, string]>(cursor);
  const filtered =
    after === null ? builder : builder.or(afterCursor(column, after[0], after[1], 'desc'));
  return filtered
    .order(column, { ascending: false })
    .order('id', { ascending: false })
    .limit(limit + 1);
}

/** Purchase orders: writes through `purchasing_save_purchase_order`, reads under RLS. */
export class SupabasePurchaseOrderRepository implements PurchaseOrderRepository {
  constructor(private readonly client: PurchasingClientLike) {}

  private async write(order: PurchaseOrderProps, expectedVersion: number | null, meta: WriteMeta) {
    const row = await call(
      this.client,
      FUNCTIONS.saveOrder,
      {
        p_org: order.organizationId,
        p_order: orderPayload(order),
        p_expected_version: expectedVersion,
        p_idempotency_key: meta.idempotencyKey,
        p_correlation_id: meta.correlationId,
      },
      OrderRowSchema,
    );
    return row.ok ? ok(toPurchaseOrder(row.value)) : row;
  }

  create(order: PurchaseOrderProps, meta: WriteMeta): AsyncResult<PurchaseOrderProps> {
    return this.write(order, null, meta);
  }

  save(order: PurchaseOrderProps, meta: WriteMeta): AsyncResult<PurchaseOrderProps> {
    return this.write(order, order.version, meta);
  }

  async findById(
    organizationId: OrganizationId,
    id: PurchaseOrderId,
  ): AsyncResult<PurchaseOrderProps | null> {
    const row = await one(
      this.client
        .from('purchase_orders')
        .select(ORDER_SELECT)
        .eq('organization_id', organizationId)
        .eq('id', id)
        .maybeSingle(),
      OrderRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toPurchaseOrder(row.value)) : row;
  }

  async list(query: PurchaseOrderListQuery): AsyncResult<Page<PurchaseOrderProps>> {
    let builder = this.client
      .from('purchase_orders')
      .select(ORDER_SELECT)
      .eq('organization_id', query.organizationId);
    if (query.statuses !== null) builder = builder.in('status', query.statuses);
    if (query.vendorId !== null) builder = builder.eq('vendor_id', query.vendorId);
    const rows = await many(
      newestFirst(builder, 'ordered_at', query.cursor, query.limit),
      OrderRowSchema,
    );
    if (!rows.ok) return rows;
    const page = pageFromRows(rows.value, query.limit, (r) => encodeCursor([r.ordered_at, r.id]));
    return ok({ items: page.items.map(toPurchaseOrder), nextCursor: page.nextCursor });
  }
}

const RecordedReceiptJson = z.object({
  receipt: ReceiptRowSchema,
  order: OrderRowSchema.nullable(),
});
const ReceiptLineViewRow = ReceiptLineRowSchema.extend({
  receipt: z.object({ id: Uuid, number: z.string(), vendor_id: Uuid, location_id: Uuid }),
});

/** Goods receipts: `purchasing_receive_goods` (stock in through `inventory_receive`), reads under RLS. */
export class SupabaseGoodsReceiptRepository implements GoodsReceiptRepository {
  constructor(private readonly client: PurchasingClientLike) {}

  async record(receipt: GoodsReceiptProps, meta: WriteMeta): AsyncResult<RecordedReceipt> {
    const result = await call(
      this.client,
      FUNCTIONS.receiveGoods,
      {
        p_org: receipt.organizationId,
        p_receipt: receiptPayload(receipt),
        p_idempotency_key: meta.idempotencyKey,
        p_correlation_id: meta.correlationId,
      },
      RecordedReceiptJson,
    );
    if (!result.ok) return result;
    return ok({
      receipt: toReceipt(result.value.receipt),
      order: result.value.order === null ? null : toPurchaseOrder(result.value.order),
    });
  }

  async findById(
    organizationId: OrganizationId,
    id: GoodsReceiptId,
  ): AsyncResult<GoodsReceiptProps | null> {
    const row = await one(
      this.client
        .from('goods_receipts')
        .select(RECEIPT_SELECT)
        .eq('organization_id', organizationId)
        .eq('id', id)
        .maybeSingle(),
      ReceiptRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toReceipt(row.value)) : row;
  }

  async findLines(
    organizationId: OrganizationId,
    lineIds: readonly GoodsReceiptLineId[],
  ): AsyncResult<readonly ReceiptLineView[]> {
    if (lineIds.length === 0) return ok([]);
    const rows = await many(
      this.client
        .from('goods_receipt_lines')
        .select('*, receipt:goods_receipts(id, number, vendor_id, location_id)')
        .eq('organization_id', organizationId)
        .in('id', lineIds),
      ReceiptLineViewRow,
    );
    if (!rows.ok) return rows;
    return ok(
      rows.value.map((r) => ({
        receiptId: r.receipt.id as GoodsReceiptId,
        receiptNumber: r.receipt.number,
        vendorId: r.receipt.vendor_id as ReceiptLineView['vendorId'],
        locationId: r.receipt.location_id as ReceiptLineView['locationId'],
        line: toReceiptLine(r),
      })),
    );
  }

  async list(query: ReceiptListQuery): AsyncResult<Page<GoodsReceiptProps>> {
    let builder = this.client
      .from('goods_receipts')
      .select(RECEIPT_SELECT)
      .eq('organization_id', query.organizationId);
    if (query.vendorId !== null) builder = builder.eq('vendor_id', query.vendorId);
    if (query.purchaseOrderId !== null)
      builder = builder.eq('purchase_order_id', query.purchaseOrderId);
    const rows = await many(
      newestFirst(builder, 'received_at', query.cursor, query.limit),
      ReceiptRowSchema,
    );
    if (!rows.ok) return rows;
    const page = pageFromRows(rows.value, query.limit, (r) => encodeCursor([r.received_at, r.id]));
    return ok({ items: page.items.map(toReceipt), nextCursor: page.nextCursor });
  }
}
