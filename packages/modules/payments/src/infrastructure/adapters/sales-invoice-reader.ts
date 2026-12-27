import {
  type InvoiceOutstanding,
  type InvoiceOutstandingLookup,
  type InvoiceOwnershipLookup,
} from '@pravah/sales';
import { asId, ok, type AsyncResult, type OrganizationId, type UserId } from '@pravah/kernel';
import { type InvoiceId } from '../../domain/ids';
import { type InvoiceOutstandingReader, type PayableInvoice } from '../../domain/ports';

/** Statuses with something left to collect (sales' `COLLECTIBLE_STATUSES`). */
const COLLECTIBLE = new Set<string>(['issued', 'partially_paid', 'overdue']);

function toPayable(invoice: InvoiceOutstanding): PayableInvoice {
  return {
    organizationId: invoice.organizationId,
    invoiceId: asId(invoice.invoiceId),
    invoiceNumber: invoice.number,
    customerId: invoice.customerId,
    // The lookup carries no contact details; checkout prefill then comes from the caller.
    customerName: null,
    customerPhone: null,
    customerEmail: null,
    payable: COLLECTIBLE.has(invoice.status),
    outstanding: invoice.outstanding,
  };
}

/**
 * The sales module's ports made for payments: `InvoiceOutstandingLookup` (what is still due) and
 * `InvoiceOwnershipLookup` (the invoice belongs to a customer record linked to the user). Built on
 * the request's adapters, so the member read stays under the member's RLS and the customer read
 * answers only for the customer's own invoices.
 */
export class SalesInvoiceOutstandingReader implements InvoiceOutstandingReader {
  constructor(
    private readonly lookups: {
      readonly outstanding: InvoiceOutstandingLookup;
      readonly ownership: InvoiceOwnershipLookup;
    },
  ) {}

  async findForOrganization(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<PayableInvoice | null> {
    const found = await this.lookups.outstanding.outstanding(organizationId, invoiceId);
    if (!found.ok) return found;
    return ok(found.value === null ? null : toPayable(found.value));
  }

  async findForCustomer(
    userId: UserId,
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<PayableInvoice | null> {
    const owned = await this.lookups.ownership.purchaseOf(userId, organizationId, invoiceId);
    if (!owned.ok) return owned;
    if (owned.value === null) return ok(null);
    return this.findForOrganization(organizationId, invoiceId);
  }
}
