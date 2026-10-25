import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireCustomerAccess } from './access';
import { PERMISSION_CUSTOMER_VIEW, type CustomersDeps } from './deps';
import { toCustomerDto } from './dto';
import { parseInput } from './parse-input';
import { type Customer } from '../domain/customer';
import {
  FindDuplicatesInputSchema,
  type DuplicateGroupDto,
  type FindDuplicatesInput,
} from '../contracts';

/** Groups of live customers with near-identical names (phone and email are unique per organization). */
export class FindDuplicatesUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(
    rawInput: FindDuplicatesInput,
    ctx: ActorContext,
  ): AsyncResult<DuplicateGroupDto[]> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_VIEW);
    if (!access.ok) return access;
    const parsed = parseInput(FindDuplicatesInputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const groups = await this.deps.customers.findDuplicateGroups(
      access.value,
      input.limit ?? this.deps.config.duplicateGroupLimit,
    );
    if (!groups.ok) return groups;
    const ids = groups.value.flatMap((g) => [...g.customerIds]);
    const customers = await this.deps.customers.findByIds(access.value, ids);
    if (!customers.ok) return customers;
    const byId = new Map<string, Customer>(customers.value.map((c) => [c.id, c]));
    return ok(
      groups.value.map((g) => ({
        reason: g.reason,
        score: g.score,
        customers: g.customerIds
          .map((id) => byId.get(id))
          .filter((c): c is Customer => c !== undefined)
          .map(toCustomerDto),
      })),
    );
  }
}
