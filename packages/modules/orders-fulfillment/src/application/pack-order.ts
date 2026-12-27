import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { PackOrderInputSchema, type PackOrderInput } from '../contracts/commands';
import { type OrderDto } from '../contracts/order-dto';
import { type OrdersFulfillmentDeps } from './deps';
import { toOrderDto } from './dto';
import { businessTransition } from './transition';
import { parseInput } from './validate';

/** The order is packed: ready at the counter for a pickup, ready to leave for a delivery. */
export class PackOrderUseCase {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'orders'>) {}

  async execute(input: PackOrderInput, ctx: ActorContext): AsyncResult<OrderDto> {
    const parsed = parseInput(PackOrderInputSchema, input);
    if (!parsed.ok) return parsed;
    const saved = await businessTransition(this.deps, ctx, parsed.value, (order, actor, now) =>
      order.pack(actor, now, parsed.value.note),
    );
    return saved.ok ? ok(toOrderDto(saved.value)) : saved;
  }
}
