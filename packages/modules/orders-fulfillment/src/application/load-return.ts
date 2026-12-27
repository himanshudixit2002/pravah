import { asId, err, ok, type ActorContext, type DomainError, type Result } from '@pravah/kernel';
import { OrderErrors } from '../domain/errors';
import { type Order } from '../domain/order';
import { type ReturnRequest } from '../domain/return-request';
import { loadOrder, requireMember } from './access';
import { PERMISSIONS, type OrdersFulfillmentDeps } from './deps';

/** A return of the caller's organization with its order (branch access applies to the order). */
export async function loadReturn(
  deps: Pick<OrdersFulfillmentDeps, 'orders' | 'returns'>,
  ctx: ActorContext,
  returnId: string,
): Promise<Result<{ request: ReturnRequest; order: Order }, DomainError>> {
  const orgId = requireMember(ctx, PERMISSIONS.manage);
  if (!orgId.ok) return orgId;
  const found = await deps.returns.findById(orgId.value, asId<'OrderReturnId'>(returnId));
  if (!found.ok) return found;
  if (found.value === null) return err(OrderErrors.ReturnNotFound({ returnId }));
  const order = await loadOrder(deps.orders, ctx, orgId.value, found.value.props.orderId);
  if (!order.ok) return err(OrderErrors.ReturnNotFound({ returnId }));
  return ok({ request: found.value, order: order.value });
}
