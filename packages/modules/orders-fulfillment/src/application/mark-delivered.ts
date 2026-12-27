import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { MarkDeliveredInputSchema, type MarkDeliveredInput } from '../contracts/commands';
import { type OrderDto } from '../contracts/order-dto';
import { businessActor, writeMeta } from './access';
import { type OrdersFulfillmentDeps } from './deps';
import { toOrderDto } from './dto';
import { tryInvoice } from './follow-ups';
import { businessTransition } from './transition';
import { parseInput } from './validate';

/**
 * Delivered (or handed over at the counter). The stock leaves against the order unless its invoice
 * already issued it; then the order is invoiced if it is not yet (sales). Own-staff deliveries need
 * proof first when the business requires it; cash collected at the door marks the order paid.
 */
export class MarkDeliveredUseCase {
  constructor(
    private readonly deps: Pick<OrdersFulfillmentDeps, 'orders' | 'settings' | 'invoicing'>,
  ) {}

  async execute(input: MarkDeliveredInput, ctx: ActorContext): AsyncResult<OrderDto> {
    const parsed = parseInput(MarkDeliveredInputSchema, input);
    if (!parsed.ok) return parsed;
    const saved = await businessTransition(
      this.deps,
      ctx,
      parsed.value,
      async (order, actor, now) => {
        const settings = await this.deps.settings.get(order.props.organizationId);
        if (!settings.ok) return settings;
        return order.deliver(
          actor,
          now,
          {
            paymentCollected: parsed.value.paymentCollected,
            requireProof: settings.value.requireDeliveryProof,
          },
          parsed.value.note,
        );
      },
    );
    if (!saved.ok) return saved;
    const invoiced = await tryInvoice(this.deps, saved.value, writeMeta(ctx, businessActor(ctx)));
    return ok(toOrderDto(invoiced));
  }
}
