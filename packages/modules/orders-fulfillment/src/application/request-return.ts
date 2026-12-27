import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { RequestReturnInputSchema, type RequestReturnInput } from '../contracts/commands';
import { type ReturnRequestDto } from '../contracts/order-dto';
import { OrderErrors } from '../domain/errors';
import { ReturnRequest } from '../domain/return-request';
import { customerActor, loadOwnOrder, writeMeta } from './access';
import { type OrdersFulfillmentDeps } from './deps';
import { toReturnDto } from './dto';
import { parseInput, scaledOf } from './validate';

/**
 * A customer asks to return (part of) a delivered order inside its return window; the business
 * reviews it. One open request per order. Publishes `OrderReturnRequested`.
 */
export class RequestReturnUseCase {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'orders' | 'returns' | 'ids'>) {}

  async execute(input: RequestReturnInput, ctx: ActorContext): AsyncResult<ReturnRequestDto> {
    const parsed = parseInput(RequestReturnInputSchema, input);
    if (!parsed.ok) return parsed;
    const own = await loadOwnOrder(this.deps.orders, ctx, parsed.value.orderId);
    if (!own.ok) return own;
    const { order, userId } = own.value;
    const existing = await this.deps.returns.listForUser(userId, order.id);
    if (!existing.ok) return existing;
    if (existing.value.some((r) => r.isOpen)) return err(OrderErrors.ReturnAlreadyOpen());
    const request = ReturnRequest.request(order, {
      id: this.deps.ids.next<'OrderReturnId'>(),
      lines: parsed.value.lines.map((l) => ({
        orderLineId: asId<'OrderLineId'>(l.orderLineId),
        quantityScaled: scaledOf(l.quantity),
      })),
      reason: parsed.value.reason,
      requestedBy: userId,
      now: ctx.clock.now(),
    });
    if (!request.ok) return request;
    const saved = await this.deps.returns.request(
      order,
      request.value,
      writeMeta(ctx, customerActor(userId)),
    );
    return saved.ok ? ok(toReturnDto(saved.value)) : saved;
  }
}
