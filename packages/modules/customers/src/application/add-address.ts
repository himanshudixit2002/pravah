import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireCustomerAccess } from './access';
import { PERMISSION_CUSTOMER_MANAGE, type CustomersDeps } from './deps';
import { toAddressDto } from './dto';
import { loadCustomer } from './load-customer';
import { parseInput } from './parse-input';
import { createAddress } from '../domain/address';
import { AddAddressInputSchema, type AddAddressInput, type AddressDto } from '../contracts';

/** Adds a postal address; a default one replaces the customer's previous default (trigger in SQL). */
export class AddAddressUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: AddAddressInput, ctx: ActorContext): AsyncResult<AddressDto> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_MANAGE);
    if (!access.ok) return access;
    const parsed = parseInput(AddAddressInputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const customer = await loadCustomer(this.deps.customers, access.value, asId(input.customerId), {
      active: true,
    });
    if (!customer.ok) return customer;
    const address = createAddress({
      ...input,
      id: asId(this.deps.ids.next()),
      customerId: customer.value.id,
      organizationId: access.value,
      actorId: ctx.actorId,
      now: ctx.clock.now(),
    });
    if (!address.ok) return address;
    const inserted = await this.deps.addresses.insert(address.value);
    return inserted.ok ? ok(toAddressDto(inserted.value)) : inserted;
  }
}
