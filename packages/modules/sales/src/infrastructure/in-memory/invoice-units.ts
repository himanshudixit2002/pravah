import { CommonErrors, err, ok, type AsyncResult, type DomainError, type Result } from '@pravah/kernel';
import { localDate, fiscalYearLabel } from '../../domain/dates';
import { SalesErrors } from '../../domain/errors';
import { invoiceIssuedEvent, invoicePaidEvent, type PendingEvent } from '../../domain/events';
import { InvoiceFingerprint } from '../../domain/fingerprint';
import { Invoice } from '../../domain/invoice';
import { isStockLine } from '../../domain/line';
import { type PaymentMethod } from '../../domain/payment-record';
import { type WriteMeta } from '../../domain/ports';
import { type InMemorySalesStore } from './store';

export function loadStored(store: InMemorySalesStore, organizationId: string, id: string): Result<Invoice, DomainError> {
  const p = store.invoices.get(id);
  return p === undefined || p.organizationId !== organizationId
    ? err(SalesErrors.InvoiceNotFound({ invoiceId: id }))
    : ok(Invoice.rehydrate(p));
}

/** Persists an aggregate's state, bumping the version like the database trigger. */
export function saveStored(store: InMemorySalesStore, invoice: Invoice): Invoice {
  invoice.bumpVersion();
  const p = invoice.snapshot();
  store.invoices.set(p.id, p);
  return Invoice.rehydrate(p);
}

export function methodsOf(store: InMemorySalesStore, invoiceId: string): PaymentMethod[] {
  return [...store.payments.values()]
    .filter((p) => p.invoiceId === invoiceId && p.kind !== 'advance')
    .map((p) => p.method);
}

/** `InvoicePaid` when a change settled the invoice. */
export function paidEvents(store: InMemorySalesStore, invoice: Invoice, becamePaid: boolean, at: Date): PendingEvent[] {
  return becamePaid ? [invoicePaidEvent(invoice.snapshot(), methodsOf(store, invoice.id), at)] : [];
}

/**
 * The in-memory twin of the core of `sales_issue_invoice`: stock first (inventory may refuse),
 * then the gapless number (so a refused issue never consumes one), fingerprint, status.
 */
export async function issueCore(
  store: InMemorySalesStore,
  invoice: Invoice,
  meta: WriteMeta,
  stockAlreadyIssued = false,
): AsyncResult<Invoice> {
  const p = invoice.snapshot();
  if (p.isProforma) return err(SalesErrors.ProformaNotIssuable());
  if (p.status !== 'draft') return err(SalesErrors.InvoiceNotDraft({ status: p.status }));
  if (p.lines.length === 0) return err(SalesErrors.InvoiceEmpty());
  const stockLines = p.lines.filter(isStockLine).map((l) => ({
    variantId: l.variantId,
    productId: l.variantId === null ? l.productId : null,
    quantity: l.quantity,
  }));
  if (stockLines.length > 0 && !stockAlreadyIssued) {
    const issued = await store.stock.issue(
      { organizationId: p.organizationId, branchId: p.branchId, invoiceId: p.id, lines: stockLines },
      meta,
    );
    if (!issued.ok) return issued;
  }
  const settings = store.settingsOf(p.organizationId);
  const issueDate = localDate(meta.now, settings.timezone);
  const fiscalYear = fiscalYearLabel(issueDate, settings.fiscalStartMonth);
  const number = store.nextNumber(p.organizationId, 'invoice', fiscalYear);
  const marked = invoice.markIssued({
    number,
    fiscalYear,
    issuedAt: meta.now,
    issueDate,
    fingerprint: InvoiceFingerprint.compute({
      organizationId: p.organizationId,
      invoiceNumber: number,
      grandTotal: p.totals.grandTotal,
      issueDate,
    }),
  });
  if (!marked.ok) return marked;
  return ok(invoice);
}

export function issuedEvents(invoice: Invoice): PendingEvent[] {
  return [invoiceIssuedEvent(invoice.snapshot())];
}

/** One non-void invoice per source and period (`invoices_one_per_source_idx`). */
export function sourceTaken(store: InMemorySalesStore, invoice: Invoice): boolean {
  const p = invoice.snapshot();
  if (p.source.id === null) return false;
  return [...store.invoices.values()].some(
    (o) =>
      o.id !== p.id &&
      o.organizationId === p.organizationId &&
      o.status !== 'void' &&
      o.source.type === p.source.type &&
      o.source.id === p.source.id &&
      o.source.period === p.source.period,
  );
}

export function conflict(record: string, details: Readonly<Record<string, unknown>> = {}) {
  return err(CommonErrors.Conflict({ record, ...details }));
}
