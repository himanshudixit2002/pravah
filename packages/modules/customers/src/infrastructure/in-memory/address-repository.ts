import { err, ok, type AsyncResult, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type AddressProps } from '../../domain/address';
import { CustomerErrors } from '../../domain/errors';
import { type AddressRepository } from '../../domain/ports';
import { type InMemoryCustomersStore } from './store';

export class InMemoryAddressRepository implements AddressRepository {
  constructor(private readonly store: InMemoryCustomersStore) {}

  insert(address: AddressProps): AsyncResult<AddressProps> {
    // The composite foreign key in SQL: an address only ever hangs off a customer of its organization.
    if (this.store.customer(address.organizationId, address.customerId) === null) {
      return Promise.resolve(err(CustomerErrors.NotFound({ customerId: address.customerId })));
    }
    // One default per customer: the trigger in SQL demotes the previous one on insert.
    if (address.isDefault) {
      for (const other of this.store.addressesOf(address.customerId)) {
        if (other.isDefault) this.store.addresses.set(other.id, { ...other, isDefault: false });
      }
    }
    this.store.addresses.set(address.id, address);
    return Promise.resolve(ok(address));
  }

  listForCustomer(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<AddressProps[]> {
    return Promise.resolve(
      ok(this.store.addressesOf(customerId).filter((a) => a.organizationId === organizationId)),
    );
  }
}
