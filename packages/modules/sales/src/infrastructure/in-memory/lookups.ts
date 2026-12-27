import { ok, type AsyncResult, type OrganizationId, type UserId } from '@pravah/kernel';
import { normaliseInvoiceNumber } from '../../domain/fingerprint';
import { Invoice, type InvoiceProps } from '../../domain/invoice';
import {
  type InvoiceLookup,
  type InvoiceOutstandingLookup,
  type InvoiceOwnershipLookup,
} from '../../domain/ports';
import {
  type InvoiceFacts,
  type InvoiceOutstanding,
  type PurchaseOwnership,
} from '../../domain/read-models';
import { factsOf } from '../../application/dto';
import { type InMemorySalesStore } from './store';

/**
 * The query ports other modules use (rewards, orders, payments, reviews), over the in-memory store.
 * Drafts are never returned: only documents a customer could hold.
 */
export class InMemoryInvoiceLookup implements InvoiceLookup, InvoiceOutstandingLookup, InvoiceOwnershipLookup {
  constructor(private readonly store: InMemorySalesStore) {}

  private find(org: OrganizationId, match: (p: InvoiceProps) => boolean): InvoiceProps | undefined {
    return [...this.store.invoices.values()].find(
      (p) => p.organizationId === org && p.status !== 'draft' && !p.isProforma && match(p),
    );
  }

  private facts(p: InvoiceProps | undefined): InvoiceFacts | null {
    return p === undefined ? null : factsOf(Invoice.rehydrate(p));
  }

  findById(org: OrganizationId, invoiceId: string): AsyncResult<InvoiceFacts | null> {
    return Promise.resolve(ok(this.facts(this.find(org, (p) => p.id === invoiceId))));
  }

  findByNumber(org: OrganizationId, number: string): AsyncResult<InvoiceFacts | null> {
    const wanted = normaliseInvoiceNumber(number);
    return Promise.resolve(
      ok(this.facts(this.find(org, (p) => p.number !== null && normaliseInvoiceNumber(p.number) === wanted))),
    );
  }

  findByFingerprint(org: OrganizationId, fingerprint: string): AsyncResult<InvoiceFacts | null> {
    return Promise.resolve(ok(this.facts(this.find(org, (p) => p.fingerprint === fingerprint))));
  }

  outstanding(org: OrganizationId, invoiceId: string): AsyncResult<InvoiceOutstanding | null> {
    const p = this.find(org, (i) => i.id === invoiceId);
    if (p === undefined) return Promise.resolve(ok(null));
    return Promise.resolve(
      ok({
        invoiceId: p.id,
        organizationId: p.organizationId,
        number: p.number,
        customerId: p.customerId,
        status: p.status,
        currency: p.currency,
        grandTotal: p.totals.grandTotal,
        outstanding: Invoice.rehydrate(p).outstanding(),
        dueAt: p.dueAt,
      }),
    );
  }

  purchaseOf(userId: UserId, org: OrganizationId, invoiceId: string): AsyncResult<PurchaseOwnership | null> {
    const p = this.find(
      org,
      (i) => i.id === invoiceId && i.customerId !== null && this.store.customerUsers.get(i.customerId) === userId,
    );
    if (p?.customerId == null) return Promise.resolve(ok(null));
    return Promise.resolve(
      ok({ invoiceId: p.id, organizationId: p.organizationId, customerId: p.customerId, status: p.status, issuedAt: p.issuedAt }),
    );
  }
}
