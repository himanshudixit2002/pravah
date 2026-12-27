import {
  decodeCursor,
  encodeCursor,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Page,
  type UserId,
} from '@pravah/kernel';
import { fiscalYearLabel, localDate } from '../../domain/dates';
import { SalesErrors } from '../../domain/errors';
import { invoiceOverdueEvent, invoiceVoidedEvent, invoiceWrittenOffEvent } from '../../domain/events';
import { type InvoiceId } from '../../domain/ids';
import { Invoice, type InvoiceProps, type InvoiceSourceType } from '../../domain/invoice';
import { COLLECTIBLE_STATUSES } from '../../domain/invoice-status';
import {
  type CheckoutOutcome,
  type InvoiceRepository,
  type IssueOutcome,
  type PosCheckoutCommand,
  type WriteMeta,
} from '../../domain/ports';
import {
  type InvoiceListQuery,
  type InvoiceSummary,
  type MyInvoiceQuery,
  type ReminderCandidate,
} from '../../domain/read-models';
import { type ReminderKind } from '../../domain/reminders';
import { checkout } from './checkout';
import { conflict, issueCore, issuedEvents, loadStored, paidEvents, saveStored, sourceTaken } from './invoice-units';
import { type InMemorySalesStore } from './store';

const DAY_MS = 86_400_000;

export function summaryOf(p: InvoiceProps): InvoiceSummary {
  const invoice = Invoice.rehydrate(p);
  return {
    id: p.id,
    organizationId: p.organizationId,
    branchId: p.branchId,
    number: p.number,
    status: p.status,
    isProforma: p.isProforma,
    customerId: p.customerId,
    customerName: p.customer?.name ?? null,
    issuedAt: p.issuedAt,
    dueAt: p.dueAt,
    grandTotal: p.totals.grandTotal,
    outstanding: invoice.outstanding(),
    sourceType: p.source.type,
    createdAt: p.createdAt,
  };
}

interface Cursor {
  readonly c: string;
  readonly i: string;
}

/** Newest first by (created_at, id), the same keyset the SQL list uses. */
export function pageInvoices(rows: InvoiceProps[], limit: number, cursor?: string): Page<InvoiceSummary> {
  const after = cursor === undefined ? null : decodeCursor<Cursor>(cursor);
  const sorted = rows
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
    .filter((r) => after === null || r.createdAt.toISOString() < after.c || (r.createdAt.toISOString() === after.c && r.id < after.i));
  const kept = sorted.slice(0, limit);
  const last = kept[kept.length - 1];
  return {
    items: kept.map(summaryOf),
    nextCursor: sorted.length > limit && last !== undefined ? encodeCursor({ c: last.createdAt.toISOString(), i: last.id }) : null,
  };
}

export class InMemoryInvoiceRepository implements InvoiceRepository {
  constructor(private readonly store: InMemorySalesStore) {}

  findById(organizationId: OrganizationId, id: InvoiceId): AsyncResult<Invoice | null> {
    const p = this.store.invoices.get(id);
    return Promise.resolve(ok(p === undefined || p.organizationId !== organizationId ? null : Invoice.rehydrate(p)));
  }

  findBySource(org: OrganizationId, type: InvoiceSourceType, sourceId: string, period: string | null): AsyncResult<Invoice | null> {
    const found = [...this.store.invoices.values()].find(
      (p) =>
        p.organizationId === org &&
        p.status !== 'void' &&
        p.source.type === type &&
        p.source.id === sourceId &&
        p.source.period === period,
    );
    return Promise.resolve(ok(found === undefined ? null : Invoice.rehydrate(found)));
  }

  list(q: InvoiceListQuery): AsyncResult<Page<InvoiceSummary>> {
    const search = q.search?.toLowerCase() ?? null;
    const rows = [...this.store.invoices.values()].filter(
      (p) =>
        p.organizationId === q.organizationId &&
        (q.statuses === null || q.statuses.includes(p.status)) &&
        (q.customerId === null || p.customerId === q.customerId) &&
        (q.branchId === null || p.branchId === q.branchId) &&
        (q.branchScope === null || p.branchId === null || q.branchScope.includes(p.branchId)) &&
        (q.isProforma === null || p.isProforma === q.isProforma) &&
        (q.issuedFrom === null || (p.issuedAt !== null && p.issuedAt >= q.issuedFrom)) &&
        (q.issuedTo === null || (p.issuedAt !== null && p.issuedAt <= q.issuedTo)) &&
        (search === null ||
          (p.number ?? '').toLowerCase().includes(search) ||
          (p.customer?.name ?? '').toLowerCase().includes(search)),
    );
    return Promise.resolve(ok(pageInvoices(rows, q.page.limit, q.page.cursor)));
  }

  listForUser(userId: UserId, q: MyInvoiceQuery): AsyncResult<Page<InvoiceSummary>> {
    const rows = [...this.store.invoices.values()].filter(
      (p) =>
        p.customerId !== null &&
        this.store.customerUsers.get(p.customerId) === userId &&
        p.status !== 'draft' &&
        (q.organizationId === null || p.organizationId === q.organizationId),
    );
    return Promise.resolve(ok(pageInvoices(rows, q.page.limit, q.page.cursor)));
  }

  saveDraft(invoice: Invoice, expectedVersion: number | null, _meta: WriteMeta): AsyncResult<Invoice> {
    const p = invoice.snapshot();
    const existing = this.store.invoices.get(p.id);
    if (expectedVersion === null) {
      if (existing !== undefined) return Promise.resolve(conflict('invoice', { reason: 'exists' }));
      if (sourceTaken(this.store, invoice)) return Promise.resolve(conflict('invoice', { reason: 'source already invoiced' }));
      if (p.isProforma && p.number === null) {
        const settings = this.store.settingsOf(p.organizationId);
        const fy = fiscalYearLabel(localDate(p.createdAt, settings.timezone), settings.fiscalStartMonth);
        invoice.assignProformaNumber(this.store.nextNumber(p.organizationId, 'proforma', fy), fy, p.createdAt);
      }
      const stored = invoice.snapshot();
      this.store.invoices.set(stored.id, { ...stored, version: 1 });
      return Promise.resolve(ok(Invoice.rehydrate({ ...stored, version: 1 })));
    }
    if (existing?.organizationId !== p.organizationId) return Promise.resolve(err(SalesErrors.InvoiceNotFound({ invoiceId: p.id })));
    if (existing.status !== 'draft') return Promise.resolve(err(SalesErrors.InvoiceNotDraft()));
    if (existing.version !== expectedVersion) return Promise.resolve(conflict('invoice', { expected: expectedVersion, actual: existing.version }));
    const next = Invoice.rehydrate({ ...p, version: existing.version, number: existing.number, fiscalYear: existing.fiscalYear });
    return Promise.resolve(ok(saveStored(this.store, next)));
  }

  async issue(
    command: { organizationId: OrganizationId; invoiceId: InvoiceId; idempotencyKey: string; stockAlreadyIssued?: boolean | undefined },
    meta: WriteMeta,
  ): AsyncResult<IssueOutcome> {
    const key = this.store.idempotencyKey(command.organizationId, 'sales.issue_invoice', command.idempotencyKey);
    const seen = this.store.idempotency.get(key);
    if (seen !== undefined) {
      if (seen !== command.invoiceId) return err(SalesErrors.IdempotencyKeyReused());
      const replay = loadStored(this.store, command.organizationId, seen);
      return replay.ok ? ok({ invoice: replay.value, replayed: true }) : replay;
    }
    const loaded = loadStored(this.store, command.organizationId, command.invoiceId);
    if (!loaded.ok) return loaded;
    const issued = await issueCore(this.store, loaded.value, meta, command.stockAlreadyIssued === true);
    if (!issued.ok) return issued;
    const saved = saveStored(this.store, issued.value);
    this.store.idempotency.set(key, saved.id);
    await this.store.publish(command.organizationId, meta, issuedEvents(saved));
    return ok({ invoice: saved, replayed: false });
  }

  async void(
    command: { organizationId: OrganizationId; invoiceId: InvoiceId; reason: string; expectedVersion: number },
    meta: WriteMeta,
  ): AsyncResult<Invoice> {
    const loaded = loadStored(this.store, command.organizationId, command.invoiceId);
    if (!loaded.ok) return loaded;
    if (loaded.value.version !== command.expectedVersion) return conflict('invoice', { expected: command.expectedVersion });
    const from = loaded.value.void(command.reason, meta.now);
    if (!from.ok) return from;
    if (from.value !== 'draft') {
      const returned = await this.store.stock.returnStock(
        { organizationId: command.organizationId, referenceType: 'invoice_void', referenceId: command.invoiceId, invoiceId: command.invoiceId, lines: null },
        meta,
      );
      if (!returned.ok) return returned;
    }
    const saved = saveStored(this.store, loaded.value);
    if (from.value !== 'draft') await this.store.publish(command.organizationId, meta, [invoiceVoidedEvent(saved.snapshot())]);
    return ok(saved);
  }

  async writeOff(
    command: { organizationId: OrganizationId; invoiceId: InvoiceId; reason: string; expectedVersion: number },
    meta: WriteMeta,
  ): AsyncResult<Invoice> {
    const loaded = loadStored(this.store, command.organizationId, command.invoiceId);
    if (!loaded.ok) return loaded;
    if (loaded.value.version !== command.expectedVersion) return conflict('invoice', { expected: command.expectedVersion });
    const change = loaded.value.writeOff(meta.now);
    if (!change.ok) return change;
    const saved = saveStored(this.store, loaded.value);
    await this.store.publish(command.organizationId, meta, [
      invoiceWrittenOffEvent(saved.snapshot(), change.value.amount, command.reason, meta.now),
      ...paidEvents(this.store, saved, change.value.becamePaid, meta.now),
    ]);
    return ok(saved);
  }

  attachQrSignature(organizationId: OrganizationId, invoiceId: InvoiceId, signature: string): AsyncResult<void> {
    const loaded = loadStored(this.store, organizationId, invoiceId);
    if (!loaded.ok) return Promise.resolve(loaded);
    if (loaded.value.status === 'draft') return Promise.resolve(err(SalesErrors.InvoiceNotOpen({ status: 'draft' })));
    loaded.value.attachQrSignature(signature);
    this.store.invoices.set(invoiceId, loaded.value.snapshot());
    return Promise.resolve(ok());
  }

  checkout(command: PosCheckoutCommand, meta: WriteMeta): AsyncResult<CheckoutOutcome> {
    return checkout(this.store, command, meta);
  }

  markOverdue(asOf: Date, _meta: WriteMeta): AsyncResult<number> {
    let count = 0;
    for (const p of [...this.store.invoices.values()]) {
      const invoice = Invoice.rehydrate(p);
      if (invoice.markOverdue(asOf)) {
        saveStored(this.store, invoice);
        count += 1;
      }
    }
    return Promise.resolve(ok(count));
  }

  reminderCandidates(asOf: Date, dueSoonDays: number, limit: number): AsyncResult<ReminderCandidate[]> {
    const horizon = asOf.getTime() + dueSoonDays * DAY_MS;
    const out: ReminderCandidate[] = [];
    for (const p of this.store.invoices.values()) {
      const invoice = Invoice.rehydrate(p);
      if (!COLLECTIBLE_STATUSES.includes(p.status) || p.dueAt === null || p.number === null) continue;
      if (p.dueAt.getTime() > horizon || invoice.outstanding().isZero()) continue;
      out.push({
        organizationId: p.organizationId,
        invoiceId: p.id,
        number: p.number,
        customerId: p.customerId,
        customer: p.customer,
        status: p.status,
        dueAt: p.dueAt,
        outstanding: invoice.outstanding(),
        timezone: this.store.settingsOf(p.organizationId).timezone,
        sent: this.store.reminders.filter((r) => r.invoiceId === p.id).map((r) => ({ kind: r.kind, sentOn: r.sentOn })),
      });
    }
    out.sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime() || (a.invoiceId < b.invoiceId ? -1 : 1));
    return Promise.resolve(ok(out.slice(0, limit)));
  }

  async recordReminder(
    command: { organizationId: OrganizationId; invoiceId: InvoiceId; kind: ReminderKind; sentOn: string; channel: string | null },
    meta: WriteMeta,
  ): AsyncResult<boolean> {
    const loaded = loadStored(this.store, command.organizationId, command.invoiceId);
    if (!loaded.ok) return loaded;
    const exists = this.store.reminders.some(
      (r) => r.invoiceId === command.invoiceId && r.kind === command.kind && r.sentOn === command.sentOn,
    );
    if (exists) return ok(false);
    this.store.reminders.push({ ...command });
    if (command.kind !== 'due_soon' && loaded.value.snapshot().dueAt !== null) {
      await this.store.publish(command.organizationId, meta, [
        invoiceOverdueEvent(loaded.value.snapshot(), loaded.value.outstanding()),
      ]);
    }
    return ok(true);
  }

  reassignCustomer(org: OrganizationId, survivor: CustomerId, losers: readonly CustomerId[], meta: WriteMeta): AsyncResult<number> {
    const isLoser = (id: string | null) => id !== null && losers.some((l) => l === id);
    let moved = 0;
    for (const p of [...this.store.invoices.values()]) {
      if (p.organizationId !== org || !isLoser(p.customerId)) continue;
      const invoice = Invoice.rehydrate(p);
      invoice.reassignCustomer(survivor, meta.now);
      saveStored(this.store, invoice);
      moved += 1;
    }
    const repoint = <T extends { organizationId: string; customerId: string | null }>(map: Map<string, T>) => {
      for (const [id, row] of map) {
        if (row.organizationId === org && isLoser(row.customerId)) map.set(id, { ...row, customerId: survivor });
      }
    };
    repoint(this.store.payments);
    repoint(this.store.creditNotes);
    repoint(this.store.quotations);
    repoint(this.store.salesOrders);
    repoint(this.store.challans);
    repoint(this.store.pendingOrders);
    for (const [id, r] of this.store.recurring) {
      if (r.organizationId === org && isLoser(r.template.customerId)) {
        this.store.recurring.set(id, { ...r, template: { ...r.template, customerId: survivor } });
      }
    }
    return Promise.resolve(ok(moved));
  }
}

