import {
  CommonErrors,
  asId,
  err,
  hasBranchAccess,
  normalizePageRequest,
  ok,
  type ActorContext,
  type AsyncResult,
  type BranchId,
} from '@pravah/kernel';
import { type OrderPageDto } from '../../contracts/order-dto';
import { ListOrdersInputSchema, type ListOrdersInput } from '../../contracts/queries';
import { requireMember } from '../access';
import { PERMISSIONS, type OrdersFulfillmentDeps } from '../deps';
import { toOrderDto } from '../dto';
import { parseInput } from '../validate';

/**
 * The business order list, newest first (keyset on placed time and id). Branch-scoped members see
 * their branches only (orders without a branch stay visible); a branch filter must be one of them.
 */
export class ListOrdersQuery {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'orders'>) {}

  async execute(input: ListOrdersInput, ctx: ActorContext): AsyncResult<OrderPageDto> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListOrdersInputSchema, input);
    if (!parsed.ok) return parsed;
    const f = parsed.value;
    const requested = f.branchId === undefined ? null : asId<'BranchId'>(f.branchId);
    if (requested !== null && !hasBranchAccess(ctx, requested)) {
      return err(CommonErrors.Forbidden({ branchId: requested }));
    }
    const scope: readonly BranchId[] | null =
      requested !== null ? [requested] : ctx.permissions === '*' ? null : ctx.branchIds;
    const page = await this.deps.orders.list({
      organizationId: orgId.value,
      statuses: f.statuses ?? null,
      paymentStatuses: f.paymentStatuses ?? null,
      method: f.method ?? null,
      branchIds: scope,
      customerId: f.customerId === undefined ? null : asId<'CustomerId'>(f.customerId),
      placedFrom: f.placedFrom === undefined ? null : new Date(f.placedFrom),
      placedTo: f.placedTo === undefined ? null : new Date(f.placedTo),
      search: f.search ?? null,
      page: normalizePageRequest({ limit: f.limit, cursor: f.cursor }),
    });
    if (!page.ok) return page;
    return ok({
      items: page.value.items.map((order) => toOrderDto(order)),
      nextCursor: page.value.nextCursor,
    });
  }
}
