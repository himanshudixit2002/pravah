import { CommonErrors, asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireCustomerAccess } from './access';
import { PERMISSION_CUSTOMER_MANAGE, type CustomersDeps } from './deps';
import { toCustomerDto } from './dto';
import { loadCustomer } from './load-customer';
import { parseInput } from './parse-input';
import {
  UpdateCustomerInputSchema,
  type CustomerDto,
  type UpdateCustomerInput,
} from '../contracts';

/** Edits profile fields with optimistic concurrency: the client sends the version it loaded. */
export class UpdateCustomerUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: UpdateCustomerInput, ctx: ActorContext): AsyncResult<CustomerDto> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_MANAGE);
    if (!access.ok) return access;
    const parsed = parseInput(UpdateCustomerInputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const customer = await loadCustomer(this.deps.customers, access.value, asId(input.customerId), {
      active: true,
    });
    if (!customer.ok) return customer;
    if (customer.value.version !== input.version) {
      return err(
        CommonErrors.Conflict({
          customerId: input.customerId,
          expectedVersion: input.version,
          actualVersion: customer.value.version,
        }),
      );
    }
    const { customerId: _id, version: _version, ...patch } = input;
    const updated = customer.value.update(patch, ctx.clock.now());
    if (!updated.ok) return updated;
    const saved = await this.deps.customers.save(customer.value);
    return saved.ok ? ok(toCustomerDto(saved.value)) : saved;
  }
}
