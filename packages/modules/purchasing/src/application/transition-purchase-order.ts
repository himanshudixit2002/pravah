import {
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type PurchaseOrderDto } from '../contracts/purchase-orders';
import { type PurchaseOrderProps } from '../domain/purchase-order';
import { PERMISSIONS, checkVersion, requireManage, writeMeta } from './access';
import { type PurchasingDeps } from './deps';
import { toPurchaseOrderDto } from './dto';
import { loadPurchaseOrder } from './loaders';

/**
 * Shared flow of the status actions (send, cancel, close): permission, load, version check, one
 * state-machine step, save. Each action is its own use case class around this helper.
 */
export async function transitionPurchaseOrder(
  deps: Pick<PurchasingDeps, 'purchaseOrders'>,
  ctx: ActorContext,
  target: { readonly purchaseOrderId: string; readonly expectedVersion: number },
  step: (
    order: PurchaseOrderProps,
    now: Date,
    organizationId: OrganizationId,
  ) => Result<PurchaseOrderProps, DomainError>,
): AsyncResult<PurchaseOrderDto> {
  const orgId = requireManage(ctx, PERMISSIONS.purchase);
  if (!orgId.ok) return orgId;
  const order = await loadPurchaseOrder(deps, orgId.value, target.purchaseOrderId);
  if (!order.ok) return order;
  const fresh = checkVersion(order.value.version, target.expectedVersion, 'purchase order');
  if (!fresh.ok) return fresh;
  const next = step(order.value, ctx.clock.now(), orgId.value);
  if (!next.ok) return next;
  const saved = await deps.purchaseOrders.save(next.value, writeMeta(ctx));
  return saved.ok ? ok(toPurchaseOrderDto(saved.value)) : saved;
}
