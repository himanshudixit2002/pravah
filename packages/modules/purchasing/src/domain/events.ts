import { type EventName, type EventPayload } from '@pravah/events';
import { type Money, type Quantity } from '@pravah/kernel';
import { type DebitNoteProps } from './debit-note';
import { type ExpenseProps } from './expense';
import { type GoodsReceiptProps } from './goods-receipt';
import { type VendorPaymentProps } from './payment';
import { type TaxBreakupEntry } from './taxes';
import { outstandingOf, type DueReminderStage, type VendorBillProps } from './vendor-bill';

/**
 * An event a write produces. The in-memory adapters build these from the stored rows and publish
 * them in the same call (ADR-0051); the SQL functions build the same payloads with
 * `jsonb_build_object` and append them to the outbox in the same transaction.
 */
export interface PendingEvent<N extends EventName = EventName> {
  readonly name: N;
  readonly payload: EventPayload<N>;
}

const money = (m: Money) => m.toJSON();
const quantity = (q: Quantity) => q.toJSON();
const iso = (d: Date) => d.toISOString();

function breakupJson(entries: readonly TaxBreakupEntry[]) {
  return entries.map((e) => ({
    taxType: e.taxType,
    rateBasisPoints: e.rateBasisPoints.toString(),
    taxableAmount: money(e.taxableAmount),
    taxAmount: money(e.taxAmount),
  }));
}

function numbered(document: { readonly number: string | null; readonly id: string }): string {
  if (document.number === null) throw new Error(`document ${document.id} has no number yet`);
  return document.number;
}

export function goodsReceivedEvent(receipt: GoodsReceiptProps): PendingEvent<'GoodsReceived'> {
  return {
    name: 'GoodsReceived',
    payload: {
      organizationId: receipt.organizationId,
      receiptId: receipt.id,
      purchaseOrderId: receipt.purchaseOrderId,
      locationId: receipt.locationId,
      lines: receipt.lines.map((l) => ({
        productId: l.productId,
        variantId: l.variantId,
        quantity: quantity(l.quantity),
        unitCost: money(l.unitCost),
      })),
      receivedAt: iso(receipt.receivedAt),
    },
  };
}

export function vendorBillRecordedEvent(bill: VendorBillProps): PendingEvent<'VendorBillRecorded'> {
  return {
    name: 'VendorBillRecorded',
    payload: {
      organizationId: bill.organizationId,
      billId: bill.id,
      billNumber: numbered(bill),
      vendorId: bill.vendorId,
      billDate: iso(bill.billDate),
      dueAt: bill.dueAt === null ? null : iso(bill.dueAt),
      subtotal: money(bill.totals.subtotal),
      taxTotal: money(bill.totals.taxTotal),
      total: money(bill.totals.total),
      taxBreakup: breakupJson(bill.taxBreakup),
      lines: bill.lines.map((l) => ({
        kind: l.kind,
        productId: l.productId,
        expenseCategoryKey: l.expenseCategoryKey,
        description: l.description,
        quantity: l.quantity === null ? null : quantity(l.quantity),
        taxableAmount: money(l.taxableAmount),
        taxAmount: money(l.taxAmount),
      })),
      reverseCharge: bill.taxContext.reverseCharge,
    },
  };
}

export function vendorBillPaidEvent(payment: VendorPaymentProps): PendingEvent<'VendorBillPaid'> {
  return {
    name: 'VendorBillPaid',
    payload: {
      organizationId: payment.organizationId,
      billId: payment.billId,
      vendorId: payment.vendorId,
      paymentId: payment.id,
      amount: money(payment.amount),
      bankAccountId: payment.bankAccountId,
      paidAt: iso(payment.paidAt),
    },
  };
}

export function vendorBillVoidedEvent(bill: VendorBillProps): PendingEvent<'VendorBillVoided'> {
  return {
    name: 'VendorBillVoided',
    payload: {
      organizationId: bill.organizationId,
      billId: bill.id,
      billNumber: numbered(bill),
      vendorId: bill.vendorId,
      reason: bill.voidReason ?? '',
      voidedAt: iso(bill.voidedAt ?? bill.updatedAt),
      total: money(bill.totals.total),
    },
  };
}

export function debitNoteIssuedEvent(note: DebitNoteProps): PendingEvent<'DebitNoteIssued'> {
  return {
    name: 'DebitNoteIssued',
    payload: {
      organizationId: note.organizationId,
      debitNoteId: note.id,
      debitNoteNumber: numbered(note),
      billId: note.billId,
      vendorId: note.vendorId,
      reason: note.reason,
      issuedAt: iso(note.issuedAt),
      subtotal: money(note.totals.subtotal),
      taxTotal: money(note.totals.taxTotal),
      total: money(note.totals.total),
      taxBreakup: breakupJson(note.taxBreakup),
      lines: note.lines.map((l) => ({
        kind: l.kind,
        productId: l.productId,
        variantId: l.variantId,
        expenseCategoryKey: l.expenseCategoryKey,
        description: l.description,
        quantity: l.quantity === null ? null : quantity(l.quantity),
        returnedQuantity: l.returnedQuantity === null ? null : quantity(l.returnedQuantity),
        taxableAmount: money(l.taxableAmount),
        taxAmount: money(l.taxAmount),
      })),
      reverseCharge: note.reverseCharge,
    },
  };
}

export function expenseRecordedEvent(expense: ExpenseProps): PendingEvent<'ExpenseRecorded'> {
  return {
    name: 'ExpenseRecorded',
    payload: {
      organizationId: expense.organizationId,
      expenseId: expense.id,
      categoryKey: expense.categoryKey,
      amount: money(expense.totals.subtotal),
      taxAmount: money(expense.totals.taxTotal),
      paidFromAccountId: expense.paidFromAccountId,
      at: iso(expense.at),
      receiptFileId: expense.receiptFileId,
    },
  };
}

export function vendorBillDueEvent(
  bill: VendorBillProps,
  stage: DueReminderStage,
): PendingEvent<'VendorBillDue'> {
  return {
    name: 'VendorBillDue',
    payload: {
      organizationId: bill.organizationId,
      billId: bill.id,
      billNumber: numbered(bill),
      vendorId: bill.vendorId,
      dueAt: iso(bill.dueAt ?? bill.billDate),
      outstanding: money(outstandingOf(bill)),
      overdue: stage === 'overdue',
    },
  };
}
