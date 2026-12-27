import {
  type CustomerFactsReader,
  type CustomerRepository,
  type LinkVerificationRepository,
} from '@pravah/customers';
import {
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type CustomerDirectory, type CustomerProfileView } from '../domain/ports';

/** The slice of the customers module engagement reads, through its public ports. */
export interface CustomersModulePorts {
  readonly customers: Pick<CustomerRepository, 'findById'>;
  readonly facts: CustomerFactsReader;
  /** The user's linked businesses (`customers_my_linked_businesses`, the caller's session). */
  readonly links: Pick<LinkVerificationRepository, 'listLinkedBusinesses'>;
}

/**
 * `CustomerDirectory` over `@pravah/customers`: profiles for masking and fraud rules, visit counts for
 * "new customer" checks, and the customer row a signed-in user is linked to.
 */
export class CustomersModuleDirectory implements CustomerDirectory {
  constructor(private readonly ports: CustomersModulePorts) {}

  async customerForUser(
    organizationId: OrganizationId,
    userId: UserId,
  ): AsyncResult<CustomerId | null> {
    const linked = await this.ports.links.listLinkedBusinesses(userId);
    if (!linked.ok) return linked;
    return ok(linked.value.find((b) => b.organizationId === organizationId)?.customerId ?? null);
  }

  async profile(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<CustomerProfileView | null> {
    const found = await this.ports.customers.findById(organizationId, customerId);
    if (!found.ok) return found;
    const customer = found.value;
    if (customer === null) return ok(null);
    const profile = customer.profile();
    return ok({
      customerId: customer.id,
      organizationId: customer.organizationId,
      displayName: profile.displayName,
      phone: profile.phone,
      email: profile.email,
      userId: customer.userId,
      active: customer.isActive(),
    });
  }

  async visitCount(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<number> {
    const facts = await this.ports.facts.read(organizationId, customerId);
    if (!facts.ok) return facts;
    return ok(facts.value?.visitCount ?? 0);
  }
}
