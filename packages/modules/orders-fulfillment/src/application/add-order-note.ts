import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { AddOrderNoteInputSchema, type AddOrderNoteInput } from '../contracts/commands';
import { type TimelineEntryDto } from '../contracts/order-dto';
import { historyDraft } from '../domain/timeline';
import { businessActor, loadOrder, requireMember, writeMeta } from './access';
import { PERMISSIONS, type OrdersFulfillmentDeps } from './deps';
import { toTimelineEntryDto } from './dto';
import { parseInput } from './validate';

/** A note on the order's timeline: internal by default, or shown to the customer. */
export class AddOrderNoteUseCase {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'orders'>) {}

  async execute(input: AddOrderNoteInput, ctx: ActorContext): AsyncResult<TimelineEntryDto> {
    const orgId = requireMember(ctx, PERMISSIONS.manage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(AddOrderNoteInputSchema, input);
    if (!parsed.ok) return parsed;
    const order = await loadOrder(this.deps.orders, ctx, orgId.value, parsed.value.orderId);
    if (!order.ok) return order;
    const meta = writeMeta(ctx, businessActor(ctx));
    const entry = await this.deps.orders.addHistory(
      order.value,
      historyDraft('note', meta.actor, meta.now, {
        fromStatus: order.value.status,
        toStatus: order.value.status,
        note: parsed.value.note,
        visibility: parsed.value.visibleToCustomer ? 'customer' : 'internal',
      }),
      meta,
    );
    return entry.ok ? ok(toTimelineEntryDto(entry.value)) : entry;
  }
}
