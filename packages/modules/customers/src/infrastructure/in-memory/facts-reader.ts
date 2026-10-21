import {
  ok,
  type AsyncResult,
  type Clock,
  type CustomerId,
  type OrganizationId,
} from '@pravah/kernel';
import { buildCustomerFacts, type CustomerFacts } from '../../domain/facts';
import { type CustomerFactsReader } from '../../domain/ports';
import { type InMemoryCustomersStore } from './store';

/** Composes profile, stats, address city and live segments the way `customers_facts` does in SQL. */
export class InMemoryCustomerFactsReader implements CustomerFactsReader {
  constructor(
    private readonly store: InMemoryCustomersStore,
    private readonly clock: Clock,
  ) {}

  read(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<CustomerFacts | null> {
    const customer = this.store.resolveMerged(organizationId, customerId);
    if (customer === null) return Promise.resolve(ok(null));
    return Promise.resolve(
      ok(
        buildCustomerFacts(
          customer,
          this.store.statsOf(customer.id),
          this.store.liveSegments(organizationId),
          this.store.cityOf(customer.id),
          this.clock.now(),
        ),
      ),
    );
  }
}
