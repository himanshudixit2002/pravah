import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { ConfirmOrderInputSchema, type ConfirmOrderInput } from '../contracts/commands';
import { type OrderDto } from '../contracts/order-dto';
import { businessActor, writeMeta } from './access';
import { type OrdersFulfillmentDeps } from './deps';
import { toOrderDto } from './dto';
import { invoiceDue, tryInvoice } from './follow-ups';
import { businessTransition } from './transition';
import { parseInput } from './validate';

/**
 * The business accepts an order: stock is reserved for its lines (`inventory_reserve`). An online
 * order is confirmed by its payment instead; confirming one by hand needs it paid, and a paid
 * online order is invoiced right away.
 */
export class ConfirmOrderUseCase {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'orders' | 'invoicing'>) {}

  async execute(input: ConfirmOrderInput, ctx: ActorContext): AsyncResult<OrderDto> {
    const parsed = parseInput(ConfirmOrderInputSchema, input);
    if (!parsed.ok) return parsed;
    const saved = await businessTransition(this.deps, ctx, parsed.value, (order, actor, now) =>
      order.confirm(actor, now, parsed.value.note),
    );
    if (!saved.ok) return saved;
    const order = invoiceDue(saved.value)
      ? await tryInvoice(this.deps, saved.value, writeMeta(ctx, businessActor(ctx)))
      : saved.value;
    return ok(toOrderDto(order));
  }
}
