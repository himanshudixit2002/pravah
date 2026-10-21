import { ok, type AsyncResult, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type CustomerFacts } from '../../domain/facts';
import { type CustomerFactsReader } from '../../domain/ports';
import { FUNCTIONS, type SupabaseLike } from './client';
import { failed } from './errors';
import { FactsResultSchema, parseRow, toCustomerFacts } from './rows';

/** One round trip: `customers_facts` evaluates every live segment in SQL and returns the facts JSON. */
export class SupabaseCustomerFactsReader implements CustomerFactsReader {
  constructor(private readonly db: SupabaseLike) {}

  async read(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<CustomerFacts | null> {
    const { data, error } = await this.db.rpc(FUNCTIONS.facts, {
      p_org: organizationId,
      p_customer: customerId,
    });
    if (error) return failed(error);
    if (data === null || data === undefined) return ok(null);
    const parsed = parseRow(FactsResultSchema, data);
    return parsed.ok ? ok(toCustomerFacts(parsed.value)) : parsed;
  }
}
