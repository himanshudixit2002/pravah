import {
  Money,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
} from '@pravah/kernel';
import { SalesErrors } from '../../domain/errors';
import { paymentRecordedEvent } from '../../domain/events';
import { type InvoiceId, type PaymentRecordId } from '../../domain/ids';
import { PaymentRecord, type PaymentRecordProps } from '../../domain/payment-record';
import {
  type PaymentOutcome,
  type PaymentRecordRepository,
  type RecordAdvanceCommand,
  type RecordPaymentCommand,
  type RefundOutcome,
  type WriteMeta,
} from '../../domain/ports';
import { loadStored, paidEvents, saveStored } from './invoice-units';
import { type InMemorySalesStore } from './store';

export class InMemoryPaymentRecordRepository implements PaymentRecordRepository {
  constructor(private readonly store: InMemorySalesStore) {}

  async record(command: RecordPaymentCommand, meta: WriteMeta): AsyncResult<PaymentOutcome> {
    const replay = this.replay(command.organizationId, 'sales.record_payment', command.idempotencyKey, command.gatewayPaymentId);
    if (replay !== null) return ok(replay);
    const invoice = loadStored(this.store, command.organizationId, command.invoiceId);
    if (!invoice.ok) return invoice;
    const change = invoice.value.applyPayment(command.amount, meta.now);
    if (!change.ok) return change;
    const record = PaymentRecord.create({
      ...this.base(command.organizationId, meta),
      id: command.id,
      invoiceId: command.invoiceId,
      customerId: invoice.value.snapshot().customerId,
      branchId: invoice.value.snapshot().branchId,
      kind: 'payment',
      method: command.method,
      amount: command.amount,
      reference: command.reference,
      bankAccountId: command.bankAccountId,
      receivedAt: command.receivedAt,
      gatewayPaymentId: command.gatewayPaymentId,
      idempotencyKey: command.idempotencyKey,
      notes: command.notes,
    });
    if (!record.ok) return record;
    this.store.payments.set(record.value.id, record.value.snapshot());
    const saved = saveStored(this.store, invoice.value);
    this.remember(command.organizationId, 'sales.record_payment', command.idempotencyKey, record.value.id);
    await this.store.publish(command.organizationId, meta, [
      paymentRecordedEvent(saved.snapshot(), record.value.snapshot()),
      ...paidEvents(this.store, saved, change.value.becamePaid, meta.now),
    ]);
    return ok({ payment: record.value, invoice: saved, replayed: false });
  }

  recordAdvance(command: RecordAdvanceCommand, meta: WriteMeta): AsyncResult<{ payment: PaymentRecord; replayed: boolean }> {
    if (command.idempotencyKey !== null) {
      const seen = this.store.idempotency.get(this.store.idempotencyKey(command.organizationId, 'sales.record_advance', command.idempotencyKey));
      const p = seen === undefined ? undefined : this.store.payments.get(seen);
      if (p !== undefined) return Promise.resolve(ok({ payment: PaymentRecord.rehydrate(p), replayed: true }));
    }
    const record = PaymentRecord.create({
      ...this.base(command.organizationId, meta),
      id: command.id,
      invoiceId: null,
      customerId: command.customerId,
      branchId: command.branchId,
      kind: 'advance',
      method: command.method,
      amount: command.amount,
      reference: command.reference,
      bankAccountId: command.bankAccountId,
      receivedAt: command.receivedAt,
      idempotencyKey: command.idempotencyKey,
      notes: command.notes,
    });
    if (!record.ok) return Promise.resolve(record);
    this.store.payments.set(record.value.id, record.value.snapshot());
    this.remember(command.organizationId, 'sales.record_advance', command.idempotencyKey, record.value.id);
    return Promise.resolve(ok({ payment: record.value, replayed: false }));
  }

  async allocateAdvance(
    command: { id: PaymentRecordId; organizationId: OrganizationId; advanceId: PaymentRecordId; invoiceId: InvoiceId; amount: Money; idempotencyKey: string | null },
    meta: WriteMeta,
  ): AsyncResult<PaymentOutcome> {
    const replay = this.replay(command.organizationId, 'sales.allocate_advance', command.idempotencyKey, null);
    if (replay !== null) return ok(replay);
    const stored = this.store.payments.get(command.advanceId);
    if (stored?.organizationId !== command.organizationId || stored.kind !== 'advance') {
      return err(SalesErrors.PaymentNotFound({ paymentId: command.advanceId }));
    }
    const advance = PaymentRecord.rehydrate(stored);
    const invoice = loadStored(this.store, command.organizationId, command.invoiceId);
    if (!invoice.ok) return invoice;
    if (invoice.value.snapshot().customerId !== stored.customerId) return err(SalesErrors.AdvanceCustomerMismatch());
    const allocated = advance.allocate(command.amount);
    if (!allocated.ok) return allocated;
    const change = invoice.value.applyPayment(command.amount, meta.now);
    if (!change.ok) return change;
    const record = PaymentRecord.create({
      ...this.base(command.organizationId, meta),
      id: command.id,
      invoiceId: command.invoiceId,
      customerId: stored.customerId,
      branchId: invoice.value.snapshot().branchId,
      kind: 'allocation',
      method: stored.method,
      amount: command.amount,
      reference: stored.reference,
      bankAccountId: stored.bankAccountId,
      receivedAt: meta.now,
      sourcePaymentId: stored.id,
      idempotencyKey: command.idempotencyKey,
    });
    if (!record.ok) return record;
    this.store.payments.set(advance.id, advance.snapshot());
    this.store.payments.set(record.value.id, record.value.snapshot());
    const saved = saveStored(this.store, invoice.value);
    this.remember(command.organizationId, 'sales.allocate_advance', command.idempotencyKey, record.value.id);
    await this.store.publish(command.organizationId, meta, [
      paymentRecordedEvent(saved.snapshot(), record.value.snapshot()),
      ...paidEvents(this.store, saved, change.value.becamePaid, meta.now),
    ]);
    return ok({ payment: record.value, invoice: saved, replayed: false });
  }

  recordRefund(
    command: { organizationId: OrganizationId; gatewayPaymentId: string; refundId: string; amount: Money; reason: string; at: Date },
    meta: WriteMeta,
  ): AsyncResult<RefundOutcome | null> {
    const stored = [...this.store.payments.values()].find(
      (p) => p.organizationId === command.organizationId && p.gatewayPaymentId === command.gatewayPaymentId,
    );
    if (stored?.invoiceId == null) return Promise.resolve(ok(null));
    const payment = PaymentRecord.rehydrate(stored);
    const invoice = loadStored(this.store, command.organizationId, stored.invoiceId);
    if (!invoice.ok) return Promise.resolve(invoice);
    const applied = payment.applyRefund({ refundId: command.refundId, amount: command.amount, reason: command.reason, at: command.at });
    if (!applied.ok) return Promise.resolve(applied);
    if (!applied.value.applied) return Promise.resolve(ok({ payment, invoice: invoice.value, applied: false }));
    const change = invoice.value.applyRefund(command.amount, meta.now);
    if (!change.ok) return Promise.resolve(change);
    this.store.payments.set(payment.id, payment.snapshot());
    const saved = saveStored(this.store, invoice.value);
    return Promise.resolve(ok({ payment, invoice: saved, applied: true }));
  }

  findById(organizationId: OrganizationId, id: PaymentRecordId): AsyncResult<PaymentRecord | null> {
    const p = this.store.payments.get(id);
    return Promise.resolve(ok(p?.organizationId === organizationId ? PaymentRecord.rehydrate(p) : null));
  }

  listForInvoice(organizationId: OrganizationId, invoiceId: InvoiceId): AsyncResult<PaymentRecord[]> {
    return Promise.resolve(ok(this.rows((p) => p.organizationId === organizationId && p.invoiceId === invoiceId)));
  }

  listAdvances(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<PaymentRecord[]> {
    return Promise.resolve(
      ok(this.rows((p) => p.organizationId === organizationId && p.kind === 'advance' && p.customerId === customerId)),
    );
  }

  private rows(filter: (p: PaymentRecordProps) => boolean): PaymentRecord[] {
    return [...this.store.payments.values()]
      .filter(filter)
      .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || (a.id < b.id ? -1 : 1))
      .map((p) => PaymentRecord.rehydrate(p));
  }

  private base(organizationId: OrganizationId, meta: WriteMeta) {
    return {
      organizationId,
      tendered: null,
      refunds: [],
      allocated: Money.zero(this.store.settingsOf(organizationId).currency),
      sourcePaymentId: null,
      cashSessionId: null,
      gatewayPaymentId: null,
      notes: null,
      createdAt: meta.now,
      createdBy: meta.actorId,
    };
  }

  private remember(org: string, scope: string, key: string | null, id: string): void {
    if (key !== null) this.store.idempotency.set(this.store.idempotencyKey(org, scope, key), id);
  }

  /** A payment seen before (same key or same gateway payment) replays its first outcome. */
  private replay(org: OrganizationId, scope: string, key: string | null, gatewayId: string | null): PaymentOutcome | null {
    const byKey = key === null ? undefined : this.store.idempotency.get(this.store.idempotencyKey(org, scope, key));
    const byGateway =
      gatewayId === null
        ? undefined
        : [...this.store.payments.values()].find((p) => p.organizationId === org && p.gatewayPaymentId === gatewayId)?.id;
    const id = byKey ?? byGateway;
    const stored = id === undefined ? undefined : this.store.payments.get(id);
    if (stored?.invoiceId == null) return null;
    const invoice = loadStored(this.store, org, stored.invoiceId);
    if (!invoice.ok) return null;
    return { payment: PaymentRecord.rehydrate(stored), invoice: invoice.value, replayed: true };
  }
}
