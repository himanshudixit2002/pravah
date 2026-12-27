import {
  CommonErrors,
  Money,
  err,
  ok,
  type AsyncResult,
  type BranchId,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { CashSession, type MethodAmounts } from '../../domain/cash-session';
import { type IsoDate } from '../../domain/dates';
import { SalesErrors } from '../../domain/errors';
import { cashSessionClosedEvent } from '../../domain/events';
import { type CashSessionId, type InvoiceId, type RecurringInvoiceId } from '../../domain/ids';
import { PaymentRecord } from '../../domain/payment-record';
import {
  type CashCloseRepository,
  type PendingOrder,
  type PendingOrderRepository,
  type RecurringInvoiceRepository,
  type WriteMeta,
} from '../../domain/ports';
import { RecurringInvoice } from '../../domain/recurring';
import { pageRows } from './document-repositories';
import { type InMemorySalesStore } from './store';

export class InMemoryRecurringInvoiceRepository implements RecurringInvoiceRepository {
  constructor(private readonly store: InMemorySalesStore) {}

  findById(org: OrganizationId, id: RecurringInvoiceId): AsyncResult<RecurringInvoice | null> {
    const p = this.store.recurring.get(id);
    return Promise.resolve(ok(p?.organizationId === org ? RecurringInvoice.rehydrate(p) : null));
  }

  list(org: OrganizationId, page: PageRequest): AsyncResult<Page<RecurringInvoice>> {
    const rows = [...this.store.recurring.values()].map((r) => ({ ...r, branchId: r.template.branchId }));
    return Promise.resolve(ok(pageRows(rows, org, null, page, (p) => RecurringInvoice.rehydrate(p))));
  }

  save(recurring: RecurringInvoice, expectedVersion: number | null, _meta: WriteMeta): AsyncResult<RecurringInvoice> {
    const p = recurring.snapshot();
    const existing = this.store.recurring.get(p.id);
    if (expectedVersion === null ? existing !== undefined : existing?.version !== expectedVersion) {
      return Promise.resolve(err(CommonErrors.Conflict({ record: 'recurring invoice' })));
    }
    const next = { ...p, version: (existing?.version ?? 0) + 1 };
    this.store.recurring.set(p.id, next);
    return Promise.resolve(ok(RecurringInvoice.rehydrate(next)));
  }

  listDue(today: IsoDate, limit: number): AsyncResult<RecurringInvoice[]> {
    const due = [...this.store.recurring.values()]
      .filter((r) => r.status === 'active' && r.nextRunOn !== null && r.nextRunOn <= today)
      .sort((a, b) => (a.nextRunOn ?? '').localeCompare(b.nextRunOn ?? '') || a.id.localeCompare(b.id))
      .slice(0, limit);
    return Promise.resolve(ok(due.map((r) => RecurringInvoice.rehydrate(r))));
  }

  recordRun(org: OrganizationId, id: RecurringInvoiceId, runOn: IsoDate, invoiceId: InvoiceId, meta: WriteMeta): AsyncResult<RecurringInvoice> {
    const p = this.store.recurring.get(id);
    if (p?.organizationId !== org) return Promise.resolve(err(SalesErrors.RecurringNotFound({ recurringInvoiceId: id })));
    if (p.lastRunOn === runOn && p.lastInvoiceId === invoiceId) return Promise.resolve(ok(RecurringInvoice.rehydrate(p)));
    const r = RecurringInvoice.rehydrate(p);
    const recorded = r.recordRun(runOn, invoiceId, meta.now);
    if (!recorded.ok) return Promise.resolve(recorded);
    const next = { ...r.snapshot(), version: p.version + 1 };
    this.store.recurring.set(id, next);
    return Promise.resolve(ok(RecurringInvoice.rehydrate(next)));
  }
}

export class InMemoryCashCloseRepository implements CashCloseRepository {
  constructor(private readonly store: InMemorySalesStore) {}

  open(session: CashSession, _meta: WriteMeta): AsyncResult<CashSession> {
    const p = session.snapshot();
    const clash = [...this.store.cashSessions.values()].some(
      (s) => s.organizationId === p.organizationId && s.branchId === p.branchId && s.status === 'open',
    );
    if (clash) return Promise.resolve(err(SalesErrors.CashSessionAlreadyOpen({ branchId: p.branchId })));
    this.store.cashSessions.set(p.id, p);
    return Promise.resolve(ok(CashSession.rehydrate(p)));
  }

  findById(org: OrganizationId, id: CashSessionId): AsyncResult<CashSession | null> {
    const p = this.store.cashSessions.get(id);
    return Promise.resolve(ok(p?.organizationId === org ? CashSession.rehydrate(p) : null));
  }

  findOpen(org: OrganizationId, branchId: BranchId): AsyncResult<CashSession | null> {
    const p = [...this.store.cashSessions.values()].find(
      (s) => s.organizationId === org && s.branchId === branchId && s.status === 'open',
    );
    return Promise.resolve(ok(p === undefined ? null : CashSession.rehydrate(p)));
  }

  list(org: OrganizationId, branchId: BranchId | null, page: PageRequest): AsyncResult<Page<CashSession>> {
    const rows = [...this.store.cashSessions.values()]
      .filter((s) => branchId === null || s.branchId === branchId)
      .map((s) => ({ ...s, createdAt: s.openedAt }));
    return Promise.resolve(ok(pageRows(rows, org, null, page, (s) => CashSession.rehydrate(s))));
  }

  async close(
    command: { organizationId: OrganizationId; sessionId: CashSessionId; counted: MethodAmounts; notes: string | null; expectedVersion: number },
    meta: WriteMeta,
  ): AsyncResult<CashSession> {
    const p = this.store.cashSessions.get(command.sessionId);
    if (p?.organizationId !== command.organizationId) return err(SalesErrors.CashSessionNotFound({ sessionId: command.sessionId }));
    if (p.version !== command.expectedVersion) return err(CommonErrors.Conflict({ record: 'cash session' }));
    const tenders = [...this.store.payments.values()]
      .filter((pay) => pay.cashSessionId === command.sessionId && pay.kind === 'payment')
      .map((pay) => ({ method: pay.method, amount: PaymentRecord.rehydrate(pay).net() }));
    const session = CashSession.rehydrate(p);
    const closed = session.close({ counted: command.counted, tenders, closedBy: meta.actorId, now: meta.now, notes: command.notes });
    if (!closed.ok) return closed;
    this.store.cashSessions.set(p.id, session.snapshot());
    await this.store.publish(command.organizationId, meta, [cashSessionClosedEvent(session.snapshot())]);
    return ok(session);
  }
}

export class InMemoryPendingOrderRepository implements PendingOrderRepository {
  constructor(private readonly db: InMemorySalesStore) {}

  private key(org: string, orderId: string): string {
    return `${org}|${orderId}`;
  }

  private put(order: PendingOrder): void {
    this.db.pendingOrders.set(this.key(order.organizationId, order.orderId), order);
  }

  store(order: PendingOrder): AsyncResult<void> {
    if (!this.db.pendingOrders.has(this.key(order.organizationId, order.orderId))) this.put(order);
    return Promise.resolve(ok());
  }

  find(org: OrganizationId, orderId: string): AsyncResult<PendingOrder | null> {
    return Promise.resolve(ok(this.db.pendingOrders.get(this.key(org, orderId)) ?? null));
  }

  addPayment(org: OrganizationId, orderId: string, payment: PendingOrder['payments'][number]): AsyncResult<PendingOrder | null> {
    const order = this.db.pendingOrders.get(this.key(org, orderId));
    if (order === undefined) return Promise.resolve(ok(null));
    if (order.payments.some((p) => p.paymentId === payment.paymentId)) return Promise.resolve(ok(order));
    const next = { ...order, payments: [...order.payments, { ...payment, amount: Money.of(payment.amount.amount, payment.amount.currency) }] };
    this.put(next);
    return Promise.resolve(ok(next));
  }

  markInvoiced(org: OrganizationId, orderId: string, invoiceId: InvoiceId): AsyncResult<void> {
    const order = this.db.pendingOrders.get(this.key(org, orderId));
    if (order !== undefined) this.put({ ...order, invoiceId });
    return Promise.resolve(ok());
  }
}
