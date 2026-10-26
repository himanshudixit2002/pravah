import { err, ok, type AsyncResult, type OrganizationId, type Page } from '@pravah/kernel';
import { type DebitNoteProps, returnedLines } from '../../domain/debit-note';
import { PurchasingErrors } from '../../domain/errors';
import { debitNoteIssuedEvent, vendorBillDueEvent, vendorBillPaidEvent } from '../../domain/events';
import { settleBills, type VendorPaymentProps } from '../../domain/payment';
import {
  type DebitNoteListQuery,
  type DebitNoteRepository,
  type DueReminder,
  type IssuedDebitNote,
  type PayablesReminderRepository,
  type PaymentListQuery,
  type RecordedPayment,
  type VendorPaymentRepository,
  type WriteMeta,
} from '../../domain/ports';
import { DOCUMENT_SERIES, type DebitNoteId } from '../../domain/types';
import { applyDebit, dueReminderStage, markReminded } from '../../domain/vendor-bill';
import { keysetPage, type InMemoryPurchasingDatabase } from './database';

const PAYMENT_SCOPE = 'purchasing.record_payment';
const DEBIT_SCOPE = 'purchasing.issue_debit_note';

/** Mirrors `purchasing_record_payment`: overpayment refused per bill, one event per payment row. */
export class InMemoryVendorPaymentRepository implements VendorPaymentRepository {
  constructor(private readonly db: InMemoryPurchasingDatabase) {}

  async record(
    payments: readonly VendorPaymentProps[],
    meta: WriteMeta,
  ): AsyncResult<RecordedPayment> {
    const first = payments[0];
    if (first === undefined) return err(PurchasingErrors.EmptyDocument());
    const replay = this.db.recall<RecordedPayment>(first.organizationId, PAYMENT_SCOPE, meta);
    if (replay !== undefined) return ok(replay);
    if (
      payments.some(
        (p) => p.vendorId !== first.vendorId || p.organizationId !== first.organizationId,
      )
    )
      return err(PurchasingErrors.VendorMismatch({ reason: 'one vendor per payment' }));
    const stored = [...this.db.bills.values()].filter(
      (b) => b.organizationId === first.organizationId,
    );
    const settled = settleBills(
      first.vendorId,
      payments.map((p) => ({ billId: p.billId, amount: p.amount })),
      stored,
      meta.at,
    );
    if (!settled.ok) return settled;
    const bills = settled.value.map((b) => ({ ...b, version: b.version + 1 }));
    for (const bill of bills) this.db.bills.set(bill.id, bill);
    for (const payment of payments) this.db.payments.set(payment.id, payment);
    await this.db.publish(first.organizationId, payments.map(vendorBillPaidEvent), meta);
    return ok(this.db.remember(first.organizationId, PAYMENT_SCOPE, meta, { payments, bills }));
  }

  list(query: PaymentListQuery): AsyncResult<Page<VendorPaymentProps>> {
    const rows = [...this.db.payments.values()].filter(
      (p) =>
        p.organizationId === query.organizationId &&
        (query.vendorId === null || p.vendorId === query.vendorId) &&
        (query.billId === null || p.billId === query.billId),
    );
    return Promise.resolve(
      ok(
        keysetPage(rows, (p) => [p.paidAt.toISOString(), p.id], 'desc', query.limit, query.cursor),
      ),
    );
  }
}

/** Mirrors `purchasing_issue_debit_note`: caps against the stored bill, returns out of stock. */
export class InMemoryDebitNoteRepository implements DebitNoteRepository {
  constructor(private readonly db: InMemoryPurchasingDatabase) {}

  async issue(note: DebitNoteProps, meta: WriteMeta): AsyncResult<IssuedDebitNote> {
    const replay = this.db.recall<IssuedDebitNote>(note.organizationId, DEBIT_SCOPE, meta);
    if (replay !== undefined) return ok(replay);
    const stored = this.db.bills.get(note.billId);
    if (stored?.organizationId !== note.organizationId)
      return err(PurchasingErrors.BillNotFound({ billId: note.billId }));
    const applied = applyDebit(
      stored,
      note.lines.map((l) => ({
        lineId: l.billLineId,
        quantity: l.quantity,
        taxableAmount: l.taxableAmount,
        taxAmount: l.taxAmount,
      })),
      note.totals.amountPayable,
      meta.at,
    );
    if (!applied.ok) return applied;
    const returns = returnedLines(note);
    const receipts = new Map(
      [...this.db.receipts.values()]
        .filter((r) => r.organizationId === note.organizationId)
        .map((r) => [r.id as string, r]),
    );
    for (const line of returns) {
      const receipt = [...receipts.values()].find((r) =>
        r.lines.some((l) => l.id === line.goodsReceiptLineId),
      );
      if (receipt === undefined || line.returnedQuantity === null)
        return err(PurchasingErrors.ReturnNotStock({ lineId: line.billLineId }));
      const quantity = line.returnedQuantity;
      receipts.set(receipt.id, {
        ...receipt,
        lines: receipt.lines.map((l) =>
          l.id === line.goodsReceiptLineId
            ? { ...l, returnedQuantity: l.returnedQuantity.add(quantity) }
            : l,
        ),
      });
    }
    const number = this.db.nextNumber(
      note.organizationId,
      DOCUMENT_SERIES.debitNote,
      note.issuedAt,
    );
    if (returns.length > 0) {
      const moved = await this.db.inventory.returnToVendor(
        note.organizationId,
        note.id,
        `Returned to vendor: ${number}`,
        returns.flatMap((l) =>
          l.productId === null ||
          l.variantId === null ||
          l.locationId === null ||
          l.returnedQuantity === null
            ? []
            : [
                {
                  productId: l.productId,
                  variantId: l.variantId,
                  locationId: l.locationId,
                  quantity: l.returnedQuantity,
                  unitCost: l.taxableAmount.multiplyRational(1000n, l.returnedQuantity.scaled),
                  batchNumber: null,
                  expiryDate: null,
                  manufacturedDate: null,
                },
              ],
        ),
        meta,
      );
      if (!moved.ok) return moved;
    }
    const issued: DebitNoteProps = { ...note, number };
    const bill = { ...applied.value, version: stored.version + 1 };
    for (const line of returns) {
      const receipt = [...receipts.values()].find((r) =>
        r.lines.some((l) => l.id === line.goodsReceiptLineId),
      );
      if (receipt !== undefined) this.db.receipts.set(receipt.id, receipt);
    }
    this.db.bills.set(bill.id, bill);
    this.db.debitNotes.set(issued.id, issued);
    await this.db.publish(issued.organizationId, [debitNoteIssuedEvent(issued)], meta);
    return ok(this.db.remember(note.organizationId, DEBIT_SCOPE, meta, { note: issued, bill }));
  }

  findById(organizationId: OrganizationId, id: DebitNoteId): AsyncResult<DebitNoteProps | null> {
    const note = this.db.debitNotes.get(id);
    return Promise.resolve(ok(note?.organizationId === organizationId ? note : null));
  }

  list(query: DebitNoteListQuery): AsyncResult<Page<DebitNoteProps>> {
    const rows = [...this.db.debitNotes.values()].filter(
      (n) =>
        n.organizationId === query.organizationId &&
        (query.billId === null || n.billId === query.billId) &&
        (query.vendorId === null || n.vendorId === query.vendorId),
    );
    return Promise.resolve(
      ok(
        keysetPage(
          rows,
          (n) => [n.issuedAt.toISOString(), n.id],
          'desc',
          query.limit,
          query.cursor,
        ),
      ),
    );
  }
}

/** Mirrors `purchasing_remind_payables_due`: each bill and stage announced once, oldest due first. */
export class InMemoryPayablesReminderRepository implements PayablesReminderRepository {
  constructor(private readonly db: InMemoryPurchasingDatabase) {}

  async remindDue(
    asOf: Date,
    dueSoonDays: number,
    limit: number,
    meta: WriteMeta,
  ): AsyncResult<readonly DueReminder[]> {
    const candidates = [...this.db.bills.values()]
      .map((bill) => ({ bill, stage: dueReminderStage(bill, asOf, dueSoonDays) }))
      .filter((c): c is DueReminder => c.stage !== null)
      .sort(
        (a, b) =>
          (a.bill.dueAt?.getTime() ?? 0) - (b.bill.dueAt?.getTime() ?? 0) ||
          (a.bill.id < b.bill.id ? -1 : 1),
      )
      .slice(0, limit);
    const reminders: DueReminder[] = [];
    for (const candidate of candidates) {
      const bill = markReminded(candidate.bill, candidate.stage, meta.at);
      this.db.bills.set(bill.id, bill);
      await this.db.publish(bill.organizationId, [vendorBillDueEvent(bill, candidate.stage)], meta);
      reminders.push({ bill, stage: candidate.stage });
    }
    return ok(reminders);
  }
}
