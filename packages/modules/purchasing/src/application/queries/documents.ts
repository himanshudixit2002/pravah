import { err, normalizePageRequest, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GetPurchaseOrderInputSchema,
  ListPurchaseOrdersInputSchema,
  type GetPurchaseOrderInput,
  type ListPurchaseOrdersInput,
  type PurchaseOrderDto,
  type PurchaseOrderPageDto,
} from '../../contracts/purchase-orders';
import {
  GetGoodsReceiptInputSchema,
  ListGoodsReceiptsInputSchema,
  type GetGoodsReceiptInput,
  type GoodsReceiptDto,
  type GoodsReceiptPageDto,
  type ListGoodsReceiptsInput,
} from '../../contracts/receipts';
import { PurchasingErrors } from '../../domain/errors';
import { type GoodsReceiptId, type PurchaseOrderId, type VendorId } from '../../domain/types';
import { VIEW_PERMISSIONS, requireAny } from '../access';
import { type PurchasingDeps } from '../deps';
import { toGoodsReceiptDto, toPurchaseOrderDto } from '../dto';
import { loadPurchaseOrder } from '../loaders';
import { parseInput } from '../validate';

/** Purchase orders, newest first, by status and vendor. */
export class ListPurchaseOrdersQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'purchaseOrders'>) {}

  async execute(
    input: ListPurchaseOrdersInput,
    ctx: ActorContext,
  ): AsyncResult<PurchaseOrderPageDto> {
    const orgId = requireAny(ctx, VIEW_PERMISSIONS.purchases);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListPurchaseOrdersInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = normalizePageRequest(parsed.value);
    const listed = await this.deps.purchaseOrders.list({
      organizationId: orgId.value,
      statuses: parsed.value.statuses ?? null,
      vendorId: (parsed.value.vendorId ?? null) as VendorId | null,
      limit: page.limit,
      cursor: page.cursor ?? null,
    });
    if (!listed.ok) return listed;
    return ok({
      items: listed.value.items.map(toPurchaseOrderDto),
      nextCursor: listed.value.nextCursor,
    });
  }
}

export class GetPurchaseOrderQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'purchaseOrders'>) {}

  async execute(input: GetPurchaseOrderInput, ctx: ActorContext): AsyncResult<PurchaseOrderDto> {
    const orgId = requireAny(ctx, VIEW_PERMISSIONS.purchases);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(GetPurchaseOrderInputSchema, input);
    if (!parsed.ok) return parsed;
    const order = await loadPurchaseOrder(this.deps, orgId.value, parsed.value.purchaseOrderId);
    return order.ok ? ok(toPurchaseOrderDto(order.value)) : order;
  }
}

/** Goods receipts, newest first, by vendor or order. */
export class ListGoodsReceiptsQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'receipts'>) {}

  async execute(
    input: ListGoodsReceiptsInput,
    ctx: ActorContext,
  ): AsyncResult<GoodsReceiptPageDto> {
    const orgId = requireAny(ctx, VIEW_PERMISSIONS.purchases);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListGoodsReceiptsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = normalizePageRequest(parsed.value);
    const listed = await this.deps.receipts.list({
      organizationId: orgId.value,
      vendorId: (parsed.value.vendorId ?? null) as VendorId | null,
      purchaseOrderId: (parsed.value.purchaseOrderId ?? null) as PurchaseOrderId | null,
      limit: page.limit,
      cursor: page.cursor ?? null,
    });
    if (!listed.ok) return listed;
    return ok({
      items: listed.value.items.map(toGoodsReceiptDto),
      nextCursor: listed.value.nextCursor,
    });
  }
}

export class GetGoodsReceiptQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'receipts'>) {}

  async execute(input: GetGoodsReceiptInput, ctx: ActorContext): AsyncResult<GoodsReceiptDto> {
    const orgId = requireAny(ctx, VIEW_PERMISSIONS.purchases);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(GetGoodsReceiptInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.receipts.findById(
      orgId.value,
      parsed.value.receiptId as GoodsReceiptId,
    );
    if (!found.ok) return found;
    return found.value === null
      ? err(PurchasingErrors.ReceiptNotFound({ receiptId: parsed.value.receiptId }))
      : ok(toGoodsReceiptDto(found.value));
  }
}
