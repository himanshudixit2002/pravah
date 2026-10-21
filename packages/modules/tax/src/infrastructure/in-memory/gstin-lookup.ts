import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type CounterpartyGstinLookup } from '../../domain/ports';

/** Tests and demos register the GSTINs the customers and purchasing modules would hold. */
export class InMemoryCounterpartyGstinLookup implements CounterpartyGstinLookup {
  private readonly customers = new Map<string, string>();
  private readonly vendors = new Map<string, string>();

  setCustomerGstin(organizationId: OrganizationId, customerId: string, gstin: string | null): void {
    if (gstin === null) this.customers.delete(`${organizationId}:${customerId}`);
    else this.customers.set(`${organizationId}:${customerId}`, gstin);
  }

  setVendorGstin(organizationId: OrganizationId, vendorId: string, gstin: string | null): void {
    if (gstin === null) this.vendors.delete(`${organizationId}:${vendorId}`);
    else this.vendors.set(`${organizationId}:${vendorId}`, gstin);
  }

  customerGstin(organizationId: OrganizationId, customerId: string): AsyncResult<string | null> {
    return Promise.resolve(ok(this.customers.get(`${organizationId}:${customerId}`) ?? null));
  }

  vendorGstin(organizationId: OrganizationId, vendorId: string): AsyncResult<string | null> {
    return Promise.resolve(ok(this.vendors.get(`${organizationId}:${vendorId}`) ?? null));
  }
}
