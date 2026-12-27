import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type OrderDto } from '../../contracts/order-dto';
import { OrderRefInputSchema, type OrderRefInput } from '../../contracts/queries';
import { loadOrder, requireMember } from '../access';
import { PERMISSIONS, type OrdersFulfillmentDeps } from '../deps';
import { toOrderDto } from '../dto';
import { parseInput } from '../validate';

/** One order of the caller's organization (and branches), with lines and fulfilment. */
export class GetOrderQuery {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'orders'>) {}

  async execute(input: OrderRefInput, ctx: ActorContext): AsyncResult<OrderDto> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(OrderRefInputSchema, input);
    if (!parsed.ok) return parsed;
    const order = await loadOrder(this.deps.orders, ctx, orgId.value, parsed.value.orderId);
    return order.ok ? ok(toOrderDto(order.value)) : order;
  }
}
