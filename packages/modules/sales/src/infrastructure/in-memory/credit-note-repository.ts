import { err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { CreditNote, priorCredits } from '../../domain/credit-note';
import { fiscalYearLabel, localDate } from '../../domain/dates';
import { SalesErrors } from '../../domain/errors';
import { creditNoteIssuedEvent } from '../../domain/events';
import { type CreditNoteId, type InvoiceId } from '../../domain/ids';
import { type Invoice } from '../../domain/invoice';
import { type CreditNoteRepository, type WriteMeta } from '../../domain/ports';
import { loadStored, paidEvents, saveStored } from './invoice-units';
import { type InMemorySalesStore } from './store';

export class InMemoryCreditNoteRepository implements CreditNoteRepository {
  constructor(private readonly store: InMemorySalesStore) {}

  async issue(
    command: { creditNote: CreditNote; idempotencyKey: string },
    meta: WriteMeta,
  ): AsyncResult<{ creditNote: CreditNote; invoice: Invoice; replayed: boolean }> {
    const cn = command.creditNote.snapshot();
    const key = this.store.idempotencyKey(cn.organizationId, 'sales.issue_credit_note', command.idempotencyKey);
    const seen = this.store.idempotency.get(key);
    if (seen !== undefined) {
      const stored = this.store.creditNotes.get(seen);
      if (stored === undefined) return err(SalesErrors.IdempotencyKeyReused());
      const invoice = loadStored(this.store, stored.organizationId, stored.invoiceId);
      return invoice.ok ? ok({ creditNote: CreditNote.rehydrate(stored), invoice: invoice.value, replayed: true }) : invoice;
    }
    const invoice = loadStored(this.store, cn.organizationId, cn.invoiceId);
    if (!invoice.ok) return invoice;
    // Re-check the per-line caps against what is stored now (the SQL function does the same).
    const before = priorCredits(
      [...this.store.creditNotes.values()].filter((n) => n.invoiceId === cn.invoiceId).flatMap((n) => n.lines),
      cn.currency,
    );
    for (const line of cn.lines) {
      if (line.invoiceLineId === null) continue;
      const source = invoice.value.snapshot().lines.find((l) => l.id === line.invoiceLineId);
      const prior = before.get(line.invoiceLineId);
      const quantity = (prior?.quantity ?? 0n) + (line.quantity?.scaled ?? 0n);
      const taxable = (prior?.taxable ?? line.taxable.subtract(line.taxable)).add(line.taxable);
      if (source === undefined || quantity > source.quantity.scaled || taxable.greaterThan(source.taxable)) {
        return err(SalesErrors.CreditNoteLineInvalid({ invoiceLineId: line.invoiceLineId }));
      }
    }
    const change = invoice.value.applyCredit(cn.total, meta.now);
    if (!change.ok) return change;
    const note = CreditNote.rehydrate(cn);
    const restock = note.restockLines();
    if (restock.length > 0) {
      const returned = await this.store.stock.returnStock(
        { organizationId: cn.organizationId, referenceType: 'credit_note', referenceId: cn.id, invoiceId: cn.invoiceId, lines: restock },
        meta,
      );
      if (!returned.ok) return returned;
    }
    const settings = this.store.settingsOf(cn.organizationId);
    const issueDate = localDate(meta.now, settings.timezone);
    const fiscalYear = fiscalYearLabel(issueDate, settings.fiscalStartMonth);
    note.markIssued(this.store.nextNumber(cn.organizationId, 'credit_note', fiscalYear), fiscalYear, meta.now, issueDate);
    this.store.creditNotes.set(cn.id, note.snapshot());
    const saved = saveStored(this.store, invoice.value);
    this.store.idempotency.set(key, cn.id);
    await this.store.publish(cn.organizationId, meta, [
      creditNoteIssuedEvent(note.snapshot()),
      ...paidEvents(this.store, saved, change.value.becamePaid, meta.now),
    ]);
    return ok({ creditNote: note, invoice: saved, replayed: false });
  }

  findById(organizationId: OrganizationId, id: CreditNoteId): AsyncResult<CreditNote | null> {
    const p = this.store.creditNotes.get(id);
    return Promise.resolve(ok(p?.organizationId === organizationId ? CreditNote.rehydrate(p) : null));
  }

  listForInvoice(organizationId: OrganizationId, invoiceId: InvoiceId): AsyncResult<CreditNote[]> {
    return Promise.resolve(
      ok(
        [...this.store.creditNotes.values()]
          .filter((n) => n.organizationId === organizationId && n.invoiceId === invoiceId)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map((n) => CreditNote.rehydrate(n)),
      ),
    );
  }
}
