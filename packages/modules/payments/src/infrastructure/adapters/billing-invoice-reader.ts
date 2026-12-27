import { type BillingInvoiceRepository } from '@pravah/billing-plans';
import { asId, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type BillingInvoiceId } from '../../domain/ids';
import { type BillingInvoiceReader, type PayableBillingInvoice } from '../../domain/ports';

/**
 * Platform invoices through billing-plans' public API. The repository runs on the caller's client, so
 * RLS (billing.manage) decides visibility; an invoice of another organization reads as missing.
 */
export class BillingPlansInvoiceReader implements BillingInvoiceReader {
  constructor(private readonly invoices: BillingInvoiceRepository) {}

  async find(
    organizationId: OrganizationId,
    id: BillingInvoiceId,
  ): AsyncResult<PayableBillingInvoice | null> {
    const found = await this.invoices.findById(asId<'BillingInvoiceId'>(id));
    if (!found.ok) return found;
    const invoice = found.value;
    if (invoice?.organizationId !== organizationId) return ok(null);
    return ok({
      id: asId(invoice.id),
      organizationId: invoice.organizationId,
      subscriptionId: asId(invoice.subscriptionId),
      number: invoice.number,
      status: invoice.status,
      total: invoice.total,
    });
  }
}
