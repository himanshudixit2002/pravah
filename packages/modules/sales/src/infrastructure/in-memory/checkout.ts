import { Money, asId, err, ok, type AsyncResult } from '@pravah/kernel';
import { SalesErrors } from '../../domain/errors';
import { paymentRecordedEvent, type PendingEvent } from '../../domain/events';
import { Invoice } from '../../domain/invoice';
import { PaymentRecord } from '../../domain/payment-record';
import { type CheckoutOutcome, type PosCheckoutCommand, type WriteMeta } from '../../domain/ports';
import { planTenders } from '../../domain/pos';
import { tenderRewards } from '../../domain/redemption';
import { issueCore, issuedEvents, loadStored, paidEvents, saveStored } from './invoice-units';
import { type InMemorySalesStore } from './store';

function paymentsOf(store: InMemorySalesStore, invoiceId: string): PaymentRecord[] {
  return [...store.payments.values()]
    .filter((p) => p.invoiceId === invoiceId)
    .map((p) => PaymentRecord.rehydrate(p));
}

/**
 * The in-memory twin of `sales_pos_checkout`: the cart's invoice is created and issued, every
 * tender becomes a payment of the open cash session, promotional-expense vouchers settle as
 * `voucher` payments (no `InvoicePaymentRecorded`: accounting books them from rewards), all as one
 * unit replayed by idempotency key.
 */
export async function checkout(
  store: InMemorySalesStore,
  command: PosCheckoutCommand,
  meta: WriteMeta,
): AsyncResult<CheckoutOutcome> {
  const draft = command.invoice.snapshot();
  const org = draft.organizationId;
  const key = store.idempotencyKey(org, 'sales.pos_checkout', command.idempotencyKey);
  const seen = store.idempotency.get(key);
  if (seen !== undefined) {
    if (seen !== draft.id) return err(SalesErrors.IdempotencyKeyReused());
    const replay = loadStored(store, org, seen);
    return replay.ok ? ok({ invoice: replay.value, payments: paymentsOf(store, seen), replayed: true }) : replay;
  }
  const session = store.cashSessions.get(command.cashSessionId);
  if (session?.organizationId !== org || session.status !== 'open' || session.branchId !== draft.branchId) {
    return err(SalesErrors.CashSessionNotOpen({ cashSessionId: command.cashSessionId }));
  }
  if (store.invoices.has(draft.id)) return err(SalesErrors.InvoiceNotDraft({ invoiceId: draft.id }));
  const vouchers = tenderRewards(draft.appliedRewards);
  const plan = planTenders({
    grandTotal: draft.totals.grandTotal,
    tenders: command.tenders,
    voucherTotal: Money.sum(
      vouchers.map((v) => v.amount),
      draft.currency,
    ),
    hasCustomer: draft.customerId !== null,
  });
  if (!plan.ok) return plan;
  const invoice = Invoice.rehydrate({ ...draft, version: 1 });
  const issued = await issueCore(store, invoice, meta);
  if (!issued.ok) return issued;
  const events: PendingEvent[] = [...issuedEvents(issued.value)];
  const payments: PaymentRecord[] = [];
  let becamePaid = false;
  const settle = (record: PaymentRecord, publish: boolean) => {
    const change = invoice.applyPayment(record.amount, meta.now);
    if (!change.ok) return change;
    becamePaid = becamePaid || change.value.becamePaid;
    payments.push(record);
    if (publish) events.push(paymentRecordedEvent(invoice.snapshot(), record.snapshot()));
    return ok();
  };
  const base = {
    organizationId: org,
    invoiceId: invoice.id,
    customerId: draft.customerId,
    branchId: draft.branchId,
    bankAccountId: null,
    receivedAt: meta.now,
    gatewayPaymentId: null,
    refunds: [],
    allocated: Money.zero(draft.currency),
    sourcePaymentId: null,
    cashSessionId: command.cashSessionId,
    idempotencyKey: null,
    notes: null,
    createdAt: meta.now,
    createdBy: meta.actorId,
  };
  for (const t of plan.value.tenders) {
    const record = PaymentRecord.create({
      ...base,
      id: asId<'PaymentRecordId'>(store.ids.next()),
      kind: 'payment',
      method: t.method,
      amount: t.amount,
      tendered: t.tendered,
      reference: t.reference,
    });
    if (!record.ok) return record;
    const applied = settle(record.value, true);
    if (!applied.ok) return applied;
  }
  for (const v of vouchers) {
    const record = PaymentRecord.create({
      ...base,
      id: asId<'PaymentRecordId'>(store.ids.next()),
      kind: 'voucher',
      method: 'other',
      amount: v.amount,
      tendered: null,
      reference: v.code,
    });
    if (!record.ok) return record;
    const applied = settle(record.value, false);
    if (!applied.ok) return applied;
  }
  const saved = saveStored(store, invoice);
  for (const p of payments) store.payments.set(p.id, p.snapshot());
  store.idempotency.set(key, saved.id);
  await store.publish(org, meta, [...events, ...paidEvents(store, saved, becamePaid, meta.now)]);
  return ok({ invoice: saved, payments, replayed: false });
}
