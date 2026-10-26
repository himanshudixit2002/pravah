import {
  ensureFeature,
  ok,
  requireBranchAccess,
  type ActorContext,
  type AsyncResult,
  type BranchId,
} from '@pravah/kernel';
import {
  CreatePurchaseOrderInputSchema,
  type CreatePurchaseOrderInput,
  type PurchaseOrderDto,
} from '../contracts/purchase-orders';
import { draftPurchaseOrder } from '../domain/purchase-order';
import { PURCHASING_FEATURES } from '../domain/types';
import { PERMISSIONS, requireManage, writeMeta } from './access';
import { type PurchasingDeps } from './deps';
import { toPurchaseOrderDto } from './dto';
import { loadActiveVendor } from './loaders';
import { buildOrderContent } from './order-content';
import { parseInput } from './validate';

/** Drafts a purchase order (numbered `PO/<fiscal year>/<n>` on create) with estimated GST. */
export class CreatePurchaseOrderUseCase {
  constructor(
    private readonly deps: Pick<
      PurchasingDeps,
      | 'vendors'
      | 'purchaseOrders'
      | 'catalog'
      | 'business'
      | 'taxCalculator'
      | 'entitlements'
      | 'ids'
    >,
  ) {}

  async execute(input: CreatePurchaseOrderInput, ctx: ActorContext): AsyncResult<PurchaseOrderDto> {
    const orgId = requireManage(ctx, PERMISSIONS.purchase);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreatePurchaseOrderInputSchema, input);
    if (!parsed.ok) return parsed;
    const feature = await ensureFeature(
      this.deps.entitlements,
      orgId.value,
      PURCHASING_FEATURES.stock,
    );
    if (!feature.ok) return feature;
    const { idempotencyKey, ...content } = parsed.value;
    if (content.locationId !== undefined && content.locationId !== null) {
      const access = requireBranchAccess(ctx, content.locationId as BranchId);
      if (!access.ok) return access;
    }
    const vendor = await loadActiveVendor(this.deps, orgId.value, content.vendorId);
    if (!vendor.ok) return vendor;
    const now = ctx.clock.now();
    const built = await buildOrderContent(this.deps, orgId.value, vendor.value, content, now);
    if (!built.ok) return built;
    const order = draftPurchaseOrder({
      id: this.deps.ids.next<'PurchaseOrderId'>(),
      organizationId: orgId.value,
      content: built.value,
      now,
    });
    if (!order.ok) return order;
    const created = await this.deps.purchaseOrders.create(
      order.value,
      writeMeta(ctx, idempotencyKey),
    );
    return created.ok ? ok(toPurchaseOrderDto(created.value)) : created;
  }
}
