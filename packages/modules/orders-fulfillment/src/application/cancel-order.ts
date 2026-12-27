import {
  hasPermission,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { CancelOrderInputSchema, type CancelOrderInput } from '../contracts/commands';
import { type OrderDto } from '../contracts/order-dto';
import { type Order } from '../domain/order';
import { type Actor } from '../domain/timeline';
import {
  businessActor,
  checkVersion,
  customerActor,
  loadOrder,
  loadOwnOrder,
  writeMeta,
} from './access';
import { PERMISSIONS, type OrdersFulfillmentDeps } from './deps';
import { toOrderDto } from './dto';
import { parseInput } from './validate';

/**
 * Cancels an order: the customer until it is packed, the business until it is shipped. A member
 * holding `order.manage` in the current organization cancels as the business; anyone else may
 * cancel only an order they placed. The reservation is released; refunds of online payments and
 * credit notes of invoiced orders follow from `OrderStatusChanged` (the follow-up handler).
 */
export class CancelOrderUseCase {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'orders'>) {}

  async execute(input: CancelOrderInput, ctx: ActorContext): AsyncResult<OrderDto> {
    const parsed = parseInput(CancelOrderInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await this.load(parsed.value.orderId, ctx);
    if (!loaded.ok) return loaded;
    const { order, actor } = loaded.value;
    const current = checkVersion(order, parsed.value.expectedVersion);
    if (!current.ok) return current;
    const version = order.props.version;
    const change = order.cancel(actor, parsed.value.reason, ctx.clock.now());
    if (!change.ok) return change;
    const saved = await this.deps.orders.saveTransition(
      order,
      change.value,
      version,
      writeMeta(ctx, actor),
    );
    return saved.ok
      ? ok(toOrderDto(saved.value, actor.kind === 'customer' ? 'customer' : 'business'))
      : saved;
  }

  private async load(
    orderId: string,
    ctx: ActorContext,
  ): Promise<Result<{ order: Order; actor: Actor }, DomainError>> {
    if (
      ctx.organizationId !== null &&
      ctx.actorId !== null &&
      hasPermission(ctx, PERMISSIONS.manage)
    ) {
      const order = await loadOrder(this.deps.orders, ctx, ctx.organizationId, orderId);
      return order.ok ? ok({ order: order.value, actor: businessActor(ctx) }) : order;
    }
    const own = await loadOwnOrder(this.deps.orders, ctx, orderId);
    return own.ok ? ok({ order: own.value.order, actor: customerActor(own.value.userId) }) : own;
  }
}
