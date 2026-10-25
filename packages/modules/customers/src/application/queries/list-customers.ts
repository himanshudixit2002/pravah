import { normalizePageRequest, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListCustomersInputSchema,
  type CustomerPageDto,
  type ListCustomersInput,
} from '../../contracts';
import { requireCustomerAccess } from '../access';
import { PERMISSION_CUSTOMER_VIEW, type CustomersDeps } from '../deps';
import { toCustomerDto, toStatsDto } from '../dto';
import { parseInput } from '../parse-input';
import { type CustomerStats } from '../../domain/stats';

/** Search (trigram on name, phone/email substring), filters and keyset pagination, newest first. */
export class ListCustomersQuery {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: ListCustomersInput, ctx: ActorContext): AsyncResult<CustomerPageDto> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_VIEW);
    if (!access.ok) return access;
    const parsed = parseInput(ListCustomersInputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const page = await this.deps.customers.list({
      organizationId: access.value,
      search: input.search === undefined || input.search.length === 0 ? undefined : input.search,
      tags: input.tags,
      isB2b: input.isB2b,
      linked: input.linked,
      includeInactive: input.includeInactive,
      page: normalizePageRequest(input),
    });
    if (!page.ok) return page;
    const stats = await this.deps.stats.getMany(
      access.value,
      page.value.items.map((c) => c.id),
    );
    if (!stats.ok) return stats;
    const byId = new Map<string, CustomerStats>(stats.value.map((s) => [s.customerId, s]));
    return ok({
      items: page.value.items.map((customer) => {
        const s = byId.get(customer.id);
        return { ...toCustomerDto(customer), stats: s === undefined ? null : toStatsDto(s) };
      }),
      nextCursor: page.value.nextCursor,
    });
  }
}
