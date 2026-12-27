import { hasPermission, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type OrderTimelineDto } from '../../contracts/order-dto';
import { OrderRefInputSchema, type OrderRefInput } from '../../contracts/queries';
import { loadOrder, loadOwnOrder } from '../access';
import { PERMISSIONS, type OrdersFulfillmentDeps } from '../deps';
import { toTimelineEntryDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Every status change and note of an order, oldest first. Members with `order.view` see internal
 * notes too; the customer who placed the order sees what is meant for them.
 */
export class GetOrderTimelineQuery {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'orders'>) {}

  async execute(input: OrderRefInput, ctx: ActorContext): AsyncResult<OrderTimelineDto> {
    const parsed = parseInput(OrderRefInputSchema, input);
    if (!parsed.ok) return parsed;
    if (
      ctx.organizationId !== null &&
      ctx.actorId !== null &&
      hasPermission(ctx, PERMISSIONS.view)
    ) {
      const order = await loadOrder(
        this.deps.orders,
        ctx,
        ctx.organizationId,
        parsed.value.orderId,
      );
      if (!order.ok) return order;
      const entries = await this.deps.orders.history(
        order.value.props.organizationId,
        order.value.id,
      );
      if (!entries.ok) return entries;
      return ok({
        orderId: order.value.id,
        status: order.value.status,
        entries: entries.value.map(toTimelineEntryDto),
      });
    }
    const own = await loadOwnOrder(this.deps.orders, ctx, parsed.value.orderId);
    if (!own.ok) return own;
    const entries = await this.deps.orders.customerHistory(own.value.userId, own.value.order.id);
    if (!entries.ok) return entries;
    return ok({
      orderId: own.value.order.id,
      status: own.value.order.status,
      entries: entries.value.map(toTimelineEntryDto),
    });
  }
}
