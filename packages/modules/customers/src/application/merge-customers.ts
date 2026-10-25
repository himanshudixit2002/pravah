import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireCustomerAccess } from './access';
import { PERMISSION_CUSTOMER_MANAGE, type CustomersDeps } from './deps';
import { toCustomerDto } from './dto';
import { parseInput } from './parse-input';
import { CustomerErrors } from '../domain/errors';
import { planMerge } from '../domain/merge';
import {
  MergeCustomersInputSchema,
  type CustomerDto,
  type MergeCustomersInput,
} from '../contracts';

/**
 * Merges losers into a survivor: field precedence from `planMerge`, then one unit of work repoints every
 * `customer_id` reference, retires the losers, re-sums stats and appends `CustomerMerged`. The plan
 * carries the versions it was computed from, so an edit that lands in between fails with `CONFLICT`.
 */
export class MergeCustomersUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: MergeCustomersInput, ctx: ActorContext): AsyncResult<CustomerDto> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_MANAGE);
    if (!access.ok) return access;
    const parsed = parseInput(MergeCustomersInputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const ids = [input.survivorId, ...input.loserIds].map((id) => asId<'CustomerId'>(id));
    const found = await this.deps.customers.findByIds(access.value, ids);
    if (!found.ok) return found;
    const byId = new Map(found.value.map((c) => [c.id, c]));
    const survivor = byId.get(asId(input.survivorId));
    if (survivor === undefined)
      return err(CustomerErrors.NotFound({ customerId: input.survivorId }));
    const losers = [];
    for (const id of input.loserIds) {
      const loser = byId.get(asId(id));
      if (loser === undefined) return err(CustomerErrors.NotFound({ customerId: id }));
      losers.push(loser.snapshot());
    }
    const plan = planMerge(survivor.snapshot(), losers);
    if (!plan.ok) return plan;
    const merged = await this.deps.customers.merge(plan.value, {
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    if (!merged.ok) return merged;
    ctx.logger.info('customers merged', {
      survivorId: input.survivorId,
      losers: input.loserIds.length,
    });
    return ok(toCustomerDto(merged.value));
  }
}
