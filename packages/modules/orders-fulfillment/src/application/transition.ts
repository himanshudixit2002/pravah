import { type ActorContext, type AsyncResult, type DomainError, type Result } from '@pravah/kernel';
import { type Order, type StatusChange } from '../domain/order';
import { type Actor } from '../domain/timeline';
import { businessActor, checkVersion, loadOrder, requireMember, writeMeta } from './access';
import { PERMISSIONS, type OrdersFulfillmentDeps } from './deps';

export type ApplyChange = (
  order: Order,
  actor: Actor,
  now: Date,
) => Result<StatusChange, DomainError> | Promise<Result<StatusChange, DomainError>>;

/**
 * The shape every business status step shares: `order.manage`, an order of the caller's
 * organization and branches, the expected version, the aggregate's rule, then one
 * `orders_transition` unit of work (status, history, stock effect, `OrderStatusChanged`).
 */
export async function businessTransition(
  deps: Pick<OrdersFulfillmentDeps, 'orders'>,
  ctx: ActorContext,
  target: { readonly orderId: string; readonly expectedVersion?: number | undefined },
  apply: ApplyChange,
): AsyncResult<Order> {
  const orgId = requireMember(ctx, PERMISSIONS.manage);
  if (!orgId.ok) return orgId;
  const order = await loadOrder(deps.orders, ctx, orgId.value, target.orderId);
  if (!order.ok) return order;
  const current = checkVersion(order.value, target.expectedVersion);
  if (!current.ok) return current;
  const version = order.value.props.version;
  const actor = businessActor(ctx);
  const now = ctx.clock.now();
  const change = await apply(order.value, actor, now);
  if (!change.ok) return change;
  return deps.orders.saveTransition(order.value, change.value, version, writeMeta(ctx, actor));
}
