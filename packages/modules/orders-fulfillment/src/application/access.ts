import {
  CommonErrors,
  asId,
  err,
  hasBranchAccess,
  ok,
  requireActor,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { OrderErrors } from '../domain/errors';
import { type Order } from '../domain/order';
import { type OrderRepository, type WriteMeta } from '../domain/ports';
import { SYSTEM_ACTOR, type Actor } from '../domain/timeline';

/** A member of the current organization holding `permission`. */
export function requireMember(
  ctx: ActorContext,
  permission: string,
): Result<OrganizationId, DomainError> {
  const allowed = requirePermission(ctx, permission);
  if (!allowed.ok) return allowed;
  return requireOrganization(ctx);
}

export function businessActor(ctx: ActorContext): Actor {
  return { kind: 'business', userId: ctx.actorId };
}

export function customerActor(userId: UserId): Actor {
  return { kind: 'customer', userId };
}

export function writeMeta(ctx: ActorContext, actor: Actor): WriteMeta {
  return { actor, correlationId: ctx.correlationId, now: ctx.clock.now() };
}

/** For the event worker and jobs. */
export function systemMeta(ctx: ActorContext): WriteMeta {
  return writeMeta(ctx, SYSTEM_ACTOR);
}

/**
 * Loads an order of the caller's organization the caller may see. Another tenant's order, or one
 * of a branch outside a branch-scoped member's branches, is "not found" (no existence leak).
 */
export async function loadOrder(
  orders: OrderRepository,
  ctx: ActorContext,
  organizationId: OrganizationId,
  orderId: string,
): Promise<Result<Order, DomainError>> {
  const found = await orders.findById(organizationId, asId<'OrderId'>(orderId));
  if (!found.ok) return found;
  if (found.value === null || !hasBranchAccess(ctx, found.value.props.branchId)) {
    return err(OrderErrors.OrderNotFound({ orderId }));
  }
  return ok(found.value);
}

/** The signed-in customer's own order; anyone else's is "not found". */
export async function loadOwnOrder(
  orders: OrderRepository,
  ctx: ActorContext,
  orderId: string,
): Promise<Result<{ order: Order; userId: UserId }, DomainError>> {
  const user = requireActor(ctx);
  if (!user.ok) return user;
  const found = await orders.findForUser(user.value, asId<'OrderId'>(orderId));
  if (!found.ok) return found;
  if (found.value === null) return err(OrderErrors.OrderNotFound({ orderId }));
  return ok({ order: found.value, userId: user.value });
}

/** The version the screen showed must still be current (optimistic concurrency). */
export function checkVersion(
  order: Order,
  expected: number | undefined,
): Result<void, DomainError> {
  if (expected === undefined || expected === order.props.version) return ok();
  return err(CommonErrors.Conflict({ record: 'order', expected, actual: order.props.version }));
}
