import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type OrderTrackingDto } from '../../contracts/order-dto';
import { OrderRefInputSchema, type OrderRefInput } from '../../contracts/queries';
import { loadOwnOrder } from '../access';
import { type OrdersFulfillmentDeps } from '../deps';
import { toOrderDto, toReturnDto, toTimelineEntryDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Live tracking of the customer's own order: status, courier tracking or delivery OTP state, the
 * customer-visible timeline and any return. Apps subscribe to `orders` through Realtime for pushes.
 */
export class TrackOrderQuery {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'orders' | 'returns'>) {}

  async execute(input: OrderRefInput, ctx: ActorContext): AsyncResult<OrderTrackingDto> {
    const parsed = parseInput(OrderRefInputSchema, input);
    if (!parsed.ok) return parsed;
    const own = await loadOwnOrder(this.deps.orders, ctx, parsed.value.orderId);
    if (!own.ok) return own;
    const { order, userId } = own.value;
    const timeline = await this.deps.orders.customerHistory(userId, order.id);
    if (!timeline.ok) return timeline;
    const returns = await this.deps.returns.listForUser(userId, order.id);
    if (!returns.ok) return returns;
    return ok({
      order: toOrderDto(order, 'customer'),
      timeline: timeline.value.map(toTimelineEntryDto),
      returns: returns.value.map(toReturnDto),
    });
  }
}
