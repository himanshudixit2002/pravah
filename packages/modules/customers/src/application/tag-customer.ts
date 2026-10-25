import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireCustomerAccess } from './access';
import { PERMISSION_CUSTOMER_MANAGE, type CustomersDeps } from './deps';
import { toCustomerDto } from './dto';
import { loadCustomer } from './load-customer';
import { parseInput } from './parse-input';
import { TagCustomerInputSchema, type CustomerDto, type TagCustomerInput } from '../contracts';

/** Adds and/or removes tags in one save. */
export class TagCustomerUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: TagCustomerInput, ctx: ActorContext): AsyncResult<CustomerDto> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_MANAGE);
    if (!access.ok) return access;
    const parsed = parseInput(TagCustomerInputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const customer = await loadCustomer(this.deps.customers, access.value, asId(input.customerId), {
      active: true,
    });
    if (!customer.ok) return customer;
    const now = ctx.clock.now();
    if (input.add !== undefined && input.add.length > 0) {
      const added = customer.value.addTags(input.add, now);
      if (!added.ok) return added;
    }
    if (input.remove !== undefined && input.remove.length > 0) {
      const removed = customer.value.removeTags(input.remove, now);
      if (!removed.ok) return removed;
    }
    const saved = await this.deps.customers.save(customer.value);
    return saved.ok ? ok(toCustomerDto(saved.value)) : saved;
  }
}
