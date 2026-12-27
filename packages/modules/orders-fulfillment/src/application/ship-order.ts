import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { ShipOrderInputSchema, type ShipOrderInput } from '../contracts/commands';
import { type OrderDto } from '../contracts/order-dto';
import { OrderErrors } from '../domain/errors';
import { validateCourierDetails } from '../domain/fulfilment';
import { type OrdersFulfillmentDeps } from './deps';
import { toOrderDto } from './dto';
import { businessTransition } from './transition';
import { parseInput } from './validate';

/**
 * Hands a packed delivery order to a courier through `CourierPort` (the manual courier records the
 * business's airway bill and fills the tracking link of known couriers). The customer sees the
 * tracking number and link on `OrderStatusChanged` and in tracking.
 */
export class ShipOrderUseCase {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'orders' | 'courier'>) {}

  async execute(input: ShipOrderInput, ctx: ActorContext): AsyncResult<OrderDto> {
    const parsed = parseInput(ShipOrderInputSchema, input);
    if (!parsed.ok) return parsed;
    const details = validateCourierDetails(parsed.value);
    if (!details.ok) return details;
    const saved = await businessTransition(
      this.deps,
      ctx,
      parsed.value,
      async (order, actor, now) => {
        const allowed = order.check('ship', actor);
        if (!allowed.ok) return allowed;
        const address = order.props.deliveryAddress;
        if (address === null) return err(OrderErrors.WrongFulfilment({ action: 'ship' }));
        const booked = await this.deps.courier.dispatch({
          organizationId: order.props.organizationId,
          orderId: order.id,
          orderNumber: order.props.number,
          courierName: details.value.courierName,
          trackingNumber: details.value.trackingNumber,
          trackingUrl: details.value.trackingUrl,
          address,
        });
        if (!booked.ok) return booked;
        return order.ship(booked.value, actor, now, parsed.value.note);
      },
    );
    return saved.ok ? ok(toOrderDto(saved.value)) : saved;
  }
}
