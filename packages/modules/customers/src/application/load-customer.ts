import { err, ok, type AsyncResult, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type Customer } from '../domain/customer';
import { CustomerErrors } from '../domain/errors';
import { type CustomerRepository } from '../domain/ports';

/** Loads a customer of the organization or fails with `CUSTOMER_NOT_FOUND`; optionally requires it live. */
export async function loadCustomer(
  repository: CustomerRepository,
  organizationId: OrganizationId,
  customerId: CustomerId,
  options: { readonly active?: boolean } = {},
): AsyncResult<Customer> {
  const found = await repository.findById(organizationId, customerId);
  if (!found.ok) return found;
  if (found.value === null) return err(CustomerErrors.NotFound({ customerId }));
  if (options.active === true && !found.value.isActive()) {
    return err(CustomerErrors.NotActive({ customerId }));
  }
  return ok(found.value);
}
