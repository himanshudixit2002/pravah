import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GetCustomer360InputSchema,
  type Customer360Dto,
  type GetCustomer360Input,
} from '../../contracts';
import { requireCustomerAccess } from '../access';
import { PERMISSION_CUSTOMER_VIEW, type CustomersDeps } from '../deps';
import { toAddressDto, toCustomerDto, toSegmentRefDto, toStatsDto } from '../dto';
import { loadCustomer } from '../load-customer';
import { parseInput } from '../parse-input';
import { segmentFactsOf, segmentsMatching } from '../../domain/facts';
import { Segment } from '../../domain/segment';
import { emptyStats } from '../../domain/stats';

/** Profile + addresses + stats + the segments the customer belongs to right now. */
export class GetCustomer360Query {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: GetCustomer360Input, ctx: ActorContext): AsyncResult<Customer360Dto> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_VIEW);
    if (!access.ok) return access;
    const parsed = parseInput(GetCustomer360InputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const customer = await loadCustomer(this.deps.customers, access.value, asId(input.customerId));
    if (!customer.ok) return customer;
    const [addresses, stats, segments] = await Promise.all([
      this.deps.addresses.listForCustomer(access.value, customer.value.id),
      this.deps.stats.get(access.value, customer.value.id),
      this.deps.segments.listForOrganization(access.value),
    ]);
    if (!addresses.ok) return addresses;
    if (!stats.ok) return stats;
    if (!segments.ok) return segments;
    const now = ctx.clock.now();
    const snapshot = customer.value.snapshot();
    const city = (addresses.value.find((a) => a.isDefault) ?? addresses.value[0])?.city ?? null;
    const facts = segmentFactsOf(snapshot, stats.value, city, now);
    const matching = segmentsMatching(
      segments.value.map((s) => s.snapshot()),
      facts,
    );
    return ok({
      customer: toCustomerDto(customer.value),
      addresses: addresses.value.map(toAddressDto),
      stats: toStatsDto(stats.value ?? emptyStats(access.value, customer.value.id, now)),
      segments: matching.map((s) => toSegmentRefDto(Segment.rehydrate(s))),
    });
  }
}
