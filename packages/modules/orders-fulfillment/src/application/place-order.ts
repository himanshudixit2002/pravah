import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type OrderDto } from '../contracts/order-dto';
import { PlaceOrderInputSchema, type PlaceOrderInput } from '../contracts/place-order';
import { buildOrderDraft } from '../domain/order-draft';
import { customerActor, writeMeta } from './access';
import { loadCheckoutContext, toCheckoutRequest } from './checkout';
import { type OrdersFulfillmentDeps } from './deps';
import { toOrderDto } from './dto';
import { parseInput } from './validate';

export interface PlaceOrderOutput {
  readonly order: OrderDto;
  /** True when this idempotency key already placed the order (a retried checkout). */
  readonly replayed: boolean;
  /** The customer pays online next (payments creates the gateway order for `order.total`). */
  readonly awaitingOnlinePayment: boolean;
}

/**
 * A signed-in customer orders from a storefront: products, listed prices, stock, ordering mode,
 * address in the service area and slot are checked; the order is numbered `ORD/…` and published
 * as `OrderPlaced`. Nothing is reserved until the business (or the payment) confirms it.
 */
export class PlaceOrderUseCase {
  constructor(
    private readonly deps: Pick<
      OrdersFulfillmentDeps,
      'orders' | 'storefronts' | 'settings' | 'catalog' | 'stock' | 'serviceAreas'
    >,
  ) {}

  async execute(input: PlaceOrderInput, ctx: ActorContext): AsyncResult<PlaceOrderOutput> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(PlaceOrderInputSchema, input);
    if (!parsed.ok) return parsed;
    const now = ctx.clock.now();
    const context = await loadCheckoutContext(this.deps, parsed.value, now);
    if (!context.ok) return context;
    const request = toCheckoutRequest(parsed.value, user.value, {
      notes: parsed.value.notes,
      customerName: parsed.value.customerName,
      idempotencyKey: parsed.value.idempotencyKey,
    });
    const draft = buildOrderDraft(request, context.value);
    if (!draft.ok) return draft;
    const placed = await this.deps.orders.place(
      draft.value,
      writeMeta(ctx, customerActor(user.value)),
    );
    if (!placed.ok) return placed;
    const order = placed.value.order;
    return ok({
      order: toOrderDto(order, 'customer'),
      replayed: placed.value.replayed,
      awaitingOnlinePayment:
        order.props.paymentMode === 'pay_online' && order.props.paymentStatus === 'unpaid',
    });
  }
}
