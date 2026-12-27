import {
  asId,
  normalizePageRequest,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type CustomerOrderPageDto } from '../../contracts/order-dto';
import { ListMyOrdersInputSchema, type ListMyOrdersInput } from '../../contracts/queries';
import { type OrdersFulfillmentDeps } from '../deps';
import { toCustomerOrderDto } from '../dto';
import { parseInput } from '../validate';

/** The customer's purchases hub: their orders from every business, newest first. */
export class ListMyOrdersQuery {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'orders'>) {}

  async execute(input: ListMyOrdersInput, ctx: ActorContext): AsyncResult<CustomerOrderPageDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(ListMyOrdersInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.orders.listForUser({
      userId: user.value,
      organizationId:
        parsed.value.organizationId === undefined
          ? null
          : asId<'OrganizationId'>(parsed.value.organizationId),
      statuses: parsed.value.statuses ?? null,
      page: normalizePageRequest({ limit: parsed.value.limit, cursor: parsed.value.cursor }),
    });
    if (!page.ok) return page;
    return ok({
      items: page.value.items.map(toCustomerOrderDto),
      nextCursor: page.value.nextCursor,
    });
  }
}
