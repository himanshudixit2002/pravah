import {
  ok,
  requireBranchAccess,
  type ActorContext,
  type AsyncResult,
  type BranchId,
} from '@pravah/kernel';
import {
  UpdatePurchaseOrderInputSchema,
  type PurchaseOrderDto,
  type UpdatePurchaseOrderInput,
} from '../contracts/purchase-orders';
import { revisePurchaseOrder } from '../domain/purchase-order';
import { PERMISSIONS, checkVersion, requireManage, writeMeta } from './access';
import { type PurchasingDeps } from './deps';
import { toPurchaseOrderDto } from './dto';
import { loadActiveVendor, loadPurchaseOrder } from './loaders';
import { buildOrderContent } from './order-content';
import { parseInput } from './validate';

/** Replaces the vendor, dates and lines of a draft order (re-priced from the catalog). */
export class UpdatePurchaseOrderUseCase {
  constructor(
    private readonly deps: Pick<
      PurchasingDeps,
      'vendors' | 'purchaseOrders' | 'catalog' | 'business' | 'taxCalculator' | 'ids'
    >,
  ) {}

  async execute(input: UpdatePurchaseOrderInput, ctx: ActorContext): AsyncResult<PurchaseOrderDto> {
    const orgId = requireManage(ctx, PERMISSIONS.purchase);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdatePurchaseOrderInputSchema, input);
    if (!parsed.ok) return parsed;
    const { purchaseOrderId, expectedVersion, ...content } = parsed.value;
    const order = await loadPurchaseOrder(this.deps, orgId.value, purchaseOrderId);
    if (!order.ok) return order;
    const fresh = checkVersion(order.value.version, expectedVersion, 'purchase order');
    if (!fresh.ok) return fresh;
    if (content.locationId !== undefined && content.locationId !== null) {
      const access = requireBranchAccess(ctx, content.locationId as BranchId);
      if (!access.ok) return access;
    }
    const vendor = await loadActiveVendor(this.deps, orgId.value, content.vendorId);
    if (!vendor.ok) return vendor;
    const now = ctx.clock.now();
    const built = await buildOrderContent(this.deps, orgId.value, vendor.value, content, now);
    if (!built.ok) return built;
    const revised = revisePurchaseOrder(order.value, built.value, now);
    if (!revised.ok) return revised;
    const saved = await this.deps.purchaseOrders.save(revised.value, writeMeta(ctx));
    return saved.ok ? ok(toPurchaseOrderDto(saved.value)) : saved;
  }
}
