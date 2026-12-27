import { normalizePageRequest, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type ReturnPageDto } from '../../contracts/order-dto';
import { ListReturnsInputSchema, type ListReturnsInput } from '../../contracts/queries';
import { requireMember } from '../access';
import { PERMISSIONS, type OrdersFulfillmentDeps } from '../deps';
import { toReturnDto } from '../dto';
import { parseInput } from '../validate';

/** The return review queue, newest first. */
export class ListReturnsQuery {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'returns'>) {}

  async execute(input: ListReturnsInput, ctx: ActorContext): AsyncResult<ReturnPageDto> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListReturnsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.returns.list({
      organizationId: orgId.value,
      statuses: parsed.value.statuses ?? null,
      page: normalizePageRequest({ limit: parsed.value.limit, cursor: parsed.value.cursor }),
    });
    if (!page.ok) return page;
    return ok({ items: page.value.items.map(toReturnDto), nextCursor: page.value.nextCursor });
  }
}
