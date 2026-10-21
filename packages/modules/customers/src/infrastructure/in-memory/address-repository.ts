import { ok, type AsyncResult, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type AddressProps } from '../../domain/address';
import { type AddressRepository } from '../../domain/ports';
import { type InMemoryCustomersStore } from './store';

export class InMemoryAddressRepository implements AddressRepository {
  constructor(private readonly store: InMemoryCustomersStore) {}

  insert(address: AddressProps): AsyncResult<AddressProps> {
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
