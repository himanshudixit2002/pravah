import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type CounterpartyGstinLookup } from '../../domain/ports';
import { FUNCTIONS, type SupabaseLike } from './client';
import { failed } from './errors';
import { GstinRowSchema, parseRow } from './rows';

/** `tax_counterparty_gstin` reads `customers` / `vendors` when those tables exist and returns null otherwise. */
export class SupabaseCounterpartyGstinLookup implements CounterpartyGstinLookup {
  constructor(private readonly db: SupabaseLike) {}

  customerGstin(organizationId: OrganizationId, customerId: string): AsyncResult<string | null> {
    return this.lookup(organizationId, 'customer', customerId);
  }

  vendorGstin(organizationId: OrganizationId, vendorId: string): AsyncResult<string | null> {
    return this.lookup(organizationId, 'vendor', vendorId);
  }

  private async lookup(
    organizationId: OrganizationId,
    kind: 'customer' | 'vendor',
    id: string,
  ): AsyncResult<string | null> {
    const { data, error } = await this.db.rpc(FUNCTIONS.counterpartyGstin, {
      p_organization_id: organizationId,
      p_kind: kind,
      p_id: id,
    });
    if (error) return failed(error);
    const parsed = parseRow(GstinRowSchema, data ?? null);
    return parsed.ok ? ok(parsed.value) : parsed;
  }
}
