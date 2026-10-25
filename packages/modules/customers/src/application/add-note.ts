import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireCustomerAccess } from './access';
import { PERMISSION_CUSTOMER_MANAGE, type CustomersDeps } from './deps';
import { toCustomerDto } from './dto';
import { loadCustomer } from './load-customer';
import { parseInput } from './parse-input';
import { AddNoteInputSchema, type AddNoteInput, type CustomerDto } from '../contracts';

/** Appends a dated note line to the customer's notes. */
export class AddNoteUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: AddNoteInput, ctx: ActorContext): AsyncResult<CustomerDto> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_MANAGE);
    if (!access.ok) return access;
    const parsed = parseInput(AddNoteInputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const customer = await loadCustomer(this.deps.customers, access.value, asId(input.customerId), {
      active: true,
    });
    if (!customer.ok) return customer;
    const appended = customer.value.appendNote(input.note, ctx.clock.now());
    if (!appended.ok) return appended;
    const saved = await this.deps.customers.save(customer.value);
    return saved.ok ? ok(toCustomerDto(saved.value)) : saved;
  }
}
