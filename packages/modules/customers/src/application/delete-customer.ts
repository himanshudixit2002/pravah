import { CommonErrors, asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireCustomerAccess } from './access';
import { PERMISSION_CUSTOMER_MANAGE, type CustomersDeps } from './deps';
import { toCustomerDto } from './dto';
import { loadCustomer } from './load-customer';
import { parseInput } from './parse-input';
import {
  DeleteCustomerInputSchema,
  type CustomerDto,
  type DeleteCustomerInput,
} from '../contracts';

/**
 * Soft delete (`active -> deleted`): the row stays for the invoices that reference it, drops out of
 * lists and segments, and frees its phone and email for a new record. Linking is untouched: a linked
 * user keeps seeing the documents they already had.
 */
export class DeleteCustomerUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: DeleteCustomerInput, ctx: ActorContext): AsyncResult<CustomerDto> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_MANAGE);
    if (!access.ok) return access;
    const parsed = parseInput(DeleteCustomerInputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const customer = await loadCustomer(this.deps.customers, access.value, asId(input.customerId));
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
    const deleted = customer.value.markDeleted(ctx.clock.now());
    if (!deleted.ok) return deleted;
    const saved = await this.deps.customers.save(customer.value);
    if (!saved.ok) return saved;
    ctx.logger.info('customer deleted', { customerId: input.customerId });
    return ok(toCustomerDto(saved.value));
  }
}
