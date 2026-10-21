import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireCustomerAccess } from './access';
import { PERMISSION_CUSTOMER_MANAGE, type CustomersDeps } from './deps';
import { toCustomerDto } from './dto';
import { parseInput } from './parse-input';
import { type Contact } from '../domain/contact';
import { Customer } from '../domain/customer';
import { CustomerErrors } from '../domain/errors';
import { validateProfile } from '../domain/profile';
import {
  CreateCustomerInputSchema,
  type CreateCustomerInput,
  type CustomerDto,
} from '../contracts';

export interface CreateCustomerOutput {
  readonly customer: CustomerDto;
  /** False when `onDuplicate: 'return_existing'` handed back an existing row. */
  readonly created: boolean;
}

/**
 * Creates a customer after a dedupe check on the normalised phone and email. A duplicate either fails
 * with `CUSTOMER_DUPLICATE` (details carry `existingCustomerId`) or, for POS flows, returns the existing row.
 */
export class CreateCustomerUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(
    rawInput: CreateCustomerInput,
    ctx: ActorContext,
  ): AsyncResult<CreateCustomerOutput> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_MANAGE);
    if (!access.ok) return access;
    const parsed = parseInput(CreateCustomerInputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const profile = validateProfile(input);
    if (!profile.ok) return profile;

    const contacts: Contact[] = [];
    if (profile.value.phone !== null) contacts.push({ type: 'phone', value: profile.value.phone });
    if (profile.value.email !== null) contacts.push({ type: 'email', value: profile.value.email });
    if (contacts.length > 0) {
      const existing = await this.deps.customers.findByContacts(access.value, contacts);
      if (!existing.ok) return existing;
      const match = existing.value[0];
      if (match !== undefined) {
        if (input.onDuplicate === 'return_existing') {
          return ok({ customer: toCustomerDto(match), created: false });
        }
        return err(CustomerErrors.Duplicate({ existingCustomerId: match.id }));
      }
    }

    const customer = Customer.create({
      ...input,
      id: this.deps.ids.next<'CustomerId'>(),
      organizationId: access.value,
      source: input.source,
      actorId: ctx.actorId,
      now: ctx.clock.now(),
      eventId: this.deps.ids.next(),
      correlationId: ctx.correlationId,
    });
    if (!customer.ok) return customer;
    const inserted = await this.deps.customers.insert(customer.value);
    if (!inserted.ok) return inserted;
    ctx.logger.info('customer created', { customerId: customer.value.id, source: input.source });
    return ok({ customer: toCustomerDto(customer.value), created: true });
  }
}
