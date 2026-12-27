import { asId, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListDeliverySlotsInputSchema,
  type DeliverySlotsDto,
  type ListDeliverySlotsInput,
} from '../../contracts/queries';
import { offeredSlots } from '../../domain/delivery-slot';
import { addDays, localDateTime } from '../../domain/local-time';
import { type OrdersFulfillmentDeps } from '../deps';
import { parseInput } from '../validate';

/** The slots a customer can book at checkout, with places left (live orders count against them). */
export class ListDeliverySlotsQuery {
  constructor(
    private readonly deps: Pick<OrdersFulfillmentDeps, 'orders' | 'settings' | 'storefronts'>,
  ) {}

  async execute(input: ListDeliverySlotsInput, ctx: ActorContext): AsyncResult<DeliverySlotsDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(ListDeliverySlotsInputSchema, input);
    if (!parsed.ok) return parsed;
    const organizationId = asId<'OrganizationId'>(parsed.value.organizationId);
    const storefront = await this.deps.storefronts.get(organizationId);
    if (!storefront.ok) return storefront;
    if (storefront.value === null)
      return ok({ enabled: false, required: false, timezone: 'Asia/Kolkata', slots: [] });
    const settings = await this.deps.settings.get(organizationId);
    if (!settings.ok) return settings;
    const slots = settings.value.slots;
    const timezone = storefront.value.timezone;
    if (!slots.enabled || !storefront.value.acceptingOrders) {
      return ok({ enabled: false, required: false, timezone, slots: [] });
    }
    const now = ctx.clock.now();
    const today = localDateTime(now, timezone).date;
    const usage = await this.deps.orders.slotUsage(
      organizationId,
      today,
      addDays(today, slots.daysAhead),
    );
    if (!usage.ok) return usage;
    return ok({
      enabled: true,
      required: slots.required,
      timezone,
      slots: offeredSlots(slots, now, timezone, usage.value),
    });
  }
}
