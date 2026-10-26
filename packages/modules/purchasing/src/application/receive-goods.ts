import {
  Money,
  Quantity,
  ensureFeature,
  err,
  ok,
  requireBranchAccess,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { type z } from 'zod';
import {
  ReceiveGoodsInputSchema,
  type GoodsReceiptDto,
  type ReceiveGoodsInput,
} from '../contracts/receipts';
import { isoDate } from '../domain/dates';
import { PurchasingErrors } from '../domain/errors';
import {
  buildGoodsReceipt,
  matchReceiptToOrder,
  type ReceiptLineDraft,
} from '../domain/goods-receipt';
import { receiveAgainstOrder, type PurchaseOrderProps } from '../domain/purchase-order';
import { PURCHASING_FEATURES, type LocationId } from '../domain/types';
import { PERMISSIONS, requireManage, writeMeta } from './access';
import { type PurchasingDeps } from './deps';
import { toGoodsReceiptDto } from './dto';
import { loadActiveVendor, loadPurchaseOrder } from './loaders';
import { DOCUMENT_CURRENCY, factsFor } from './order-content';
import { moneyOf, parseInput, textOrNull } from './validate';

type ParsedReceipt = z.output<typeof ReceiveGoodsInputSchema>;

type Deps = Pick<
  PurchasingDeps,
  'vendors' | 'purchaseOrders' | 'receipts' | 'catalog' | 'business' | 'entitlements' | 'ids'
>;

/**
 * Records a goods receipt (`GRN/<fiscal year>/<n>`), partial or complete, against a sent order or
 * standalone. The stock goes in through inventory in the same write and `GoodsReceived` follows, so
 * accounting debits inventory against goods received not invoiced. Batches need
 * `inventory.advanced`.
 */
export class ReceiveGoodsUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: ReceiveGoodsInput, ctx: ActorContext): AsyncResult<GoodsReceiptDto> {
    const orgId = requireManage(ctx, PERMISSIONS.purchase);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ReceiveGoodsInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    let order: PurchaseOrderProps | null = null;
    if (p.purchaseOrderId !== undefined) {
      const loaded = await loadPurchaseOrder(this.deps, orgId.value, p.purchaseOrderId);
      if (!loaded.ok) return loaded;
      order = loaded.value;
      if (p.vendorId !== undefined && p.vendorId !== order.vendorId)
        return err(PurchasingErrors.VendorMismatch({ purchaseOrderId: order.id }));
    }
    const vendor = await loadActiveVendor(
      this.deps,
      orgId.value,
      order?.vendorId ?? p.vendorId ?? '',
    );
    if (!vendor.ok) return vendor;
    const location = await this.locationFor(orgId.value, p.locationId ?? order?.locationId ?? null);
    if (!location.ok) return location;
    const access = requireBranchAccess(ctx, location.value);
    if (!access.ok) return access;
    if (p.lines.some((l) => l.batch !== undefined)) {
      const advanced = await ensureFeature(
        this.deps.entitlements,
        orgId.value,
        PURCHASING_FEATURES.batches,
      );
      if (!advanced.ok) return advanced;
    }
    const lines = await this.buildLines(orgId.value, p.lines, order);
    if (!lines.ok) return lines;
    const now = ctx.clock.now();
    const receipt = buildGoodsReceipt({
      id: this.deps.ids.next<'GoodsReceiptId'>(),
      organizationId: orgId.value,
      vendorId: vendor.value.id,
      purchaseOrderId: order?.id ?? null,
      locationId: location.value,
      receivedAt: p.receivedAt === undefined ? now : new Date(p.receivedAt),
      vendorReference: textOrNull(p.vendorReference),
      notes: textOrNull(p.notes),
      currency: DOCUMENT_CURRENCY,
      lines: lines.value,
      now,
    });
    if (!receipt.ok) return receipt;
    // Fail early with the precise error; the repository re-checks under its row lock.
    const against = matchReceiptToOrder(receipt.value, order);
    if (!against.ok) return against;
    if (order !== null) {
      const booked = receiveAgainstOrder(order, against.value, now);
      if (!booked.ok) return booked;
    }
    const recorded = await this.deps.receipts.record(
      receipt.value,
      writeMeta(ctx, p.idempotencyKey),
    );
    return recorded.ok ? ok(toGoodsReceiptDto(recorded.value.receipt)) : recorded;
  }

  private async locationFor(
    organizationId: OrganizationId,
    named: string | null,
  ): AsyncResult<LocationId> {
    if (named !== null) return ok(named as LocationId);
    const profile = await this.deps.business.profile(organizationId);
    if (!profile.ok) return profile;
    return profile.value.defaultLocationId === null
      ? err(PurchasingErrors.LocationNotFound({ reason: 'no default branch' }))
      : ok(profile.value.defaultLocationId);
  }

  private async buildLines(
    organizationId: OrganizationId,
    inputs: ParsedReceipt['lines'],
    order: PurchaseOrderProps | null,
  ): AsyncResult<ReceiptLineDraft[]> {
    const standalone = inputs
      .filter((l) => l.purchaseOrderLineId === undefined)
      .map((l) => l.variantId ?? '');
    const facts = await factsFor(this.deps, organizationId, standalone);
    if (!facts.ok) return facts;
    const drafts: ReceiptLineDraft[] = [];
    for (const line of inputs) {
      const batch =
        line.batch === undefined
          ? null
          : {
              batchNumber: line.batch.batchNumber,
              expiryDate: line.batch.expiryDate == null ? null : isoDate(line.batch.expiryDate),
              manufacturedDate:
                line.batch.manufacturedDate == null ? null : isoDate(line.batch.manufacturedDate),
            };
      const cost = line.unitCost === undefined ? null : moneyOf(line.unitCost);
      if (cost !== null && !cost.ok) return cost;
      if (line.purchaseOrderLineId !== undefined) {
        const orderLine = order?.lines.find((l) => l.id === line.purchaseOrderLineId);
        if (
          orderLine === undefined ||
          (line.variantId !== undefined && line.variantId !== orderLine.variantId)
        )
          return err(PurchasingErrors.LineNotFound({ lineId: line.purchaseOrderLineId }));
        drafts.push({
          id: this.deps.ids.next<'GoodsReceiptLineId'>(),
          purchaseOrderLineId: orderLine.id,
          productId: orderLine.productId,
          variantId: orderLine.variantId,
          description: orderLine.description,
          hsnSac: orderLine.hsnSac,
          quantity: Quantity.of(line.quantity, orderLine.quantity.unit),
          unitCost: cost?.value ?? orderLine.unitCost,
          batch,
        });
        continue;
      }
      const product = facts.value.get(line.variantId ?? '');
      if (product === undefined)
        return err(PurchasingErrors.ProductNotFound({ variantId: line.variantId }));
      if (product.type === 'service')
        return err(PurchasingErrors.NotStockable({ variantId: product.variantId }));
      drafts.push({
        id: this.deps.ids.next<'GoodsReceiptLineId'>(),
        purchaseOrderLineId: null,
        productId: product.productId,
        variantId: product.variantId,
        description: product.name,
        hsnSac: product.hsnSac,
        quantity: Quantity.of(line.quantity, product.unit),
        unitCost: cost?.value ?? product.costPrice ?? Money.zero(DOCUMENT_CURRENCY),
        batch,
      });
    }
    return ok(drafts);
  }
}
