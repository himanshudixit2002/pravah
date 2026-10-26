import { Money, type Quantity } from '@pravah/kernel';
import { type VendorBillDto } from '../contracts/bills';
import {
  type ExpenseCategoryDto,
  type ExpenseDto,
  type RecurringExpenseDto,
} from '../contracts/expenses';
import { type PurchaseOrderDto } from '../contracts/purchase-orders';
import { type GoodsReceiptDto } from '../contracts/receipts';
import {
  type DebitNoteDto,
  type DueReminderDto,
  type PayablesSummaryDto,
  type VendorPaymentDto,
} from '../contracts/settlements';
import { type VendorDto } from '../contracts/vendors';
import { type DebitNoteProps } from '../domain/debit-note';
import { type ExpenseProps } from '../domain/expense';
import { type ExpenseCategoryProps } from '../domain/expense-category';
import { type GoodsReceiptProps } from '../domain/goods-receipt';
import { AGING_BUCKETS, type PayablesSummary } from '../domain/payables';
import { type VendorPaymentProps } from '../domain/payment';
import { type DueReminder } from '../domain/ports';
import { openQuantity, type PurchaseOrderProps } from '../domain/purchase-order';
import { type RecurringExpenseProps } from '../domain/recurring-expense';
import { type DocumentTotals, type TaxBreakupEntry } from '../domain/taxes';
import { isOverdue, outstandingOf, type VendorBillProps } from '../domain/vendor-bill';
import { type VendorProps } from '../domain/vendor';

const money = (m: Money) => m.toJSON();
const quantity = (q: Quantity) => q.toJSON();
const iso = (d: Date) => d.toISOString();
const isoOrNull = (d: Date | null) => (d === null ? null : d.toISOString());

function totals(t: DocumentTotals) {
  return {
    subtotal: money(t.subtotal),
    taxTotal: money(t.taxTotal),
    total: money(t.total),
    amountPayable: money(t.amountPayable),
  };
}

function breakup(entries: readonly TaxBreakupEntry[]) {
  return entries.map((e) => ({
    taxType: e.taxType,
    rateBasisPoints: e.rateBasisPoints.toString(),
    taxableAmount: money(e.taxableAmount),
    taxAmount: money(e.taxAmount),
  }));
}

export function toVendorDto(v: VendorProps): VendorDto {
  return {
    id: v.id,
    organizationId: v.organizationId,
    name: v.name,
    legalName: v.legalName,
    gstTreatment: v.gstTreatment,
    gstin: v.gstin,
    pan: v.pan,
    stateCode: v.stateCode,
    email: v.email,
    phone: v.phone,
    contactPerson: v.contactPerson,
    address: { ...v.address },
    paymentTermsDays: v.paymentTermsDays,
    bank: v.bank === null ? null : { ...v.bank },
    notes: v.notes,
    archivedAt: isoOrNull(v.archivedAt),
    version: v.version,
    createdAt: iso(v.createdAt),
    updatedAt: iso(v.updatedAt),
  };
}

export function toPurchaseOrderDto(o: PurchaseOrderProps): PurchaseOrderDto {
  return {
    id: o.id,
    organizationId: o.organizationId,
    number: o.number,
    vendorId: o.vendorId,
    locationId: o.locationId,
    status: o.status,
    orderedAt: iso(o.orderedAt),
    expectedAt: isoOrNull(o.expectedAt),
    currency: o.currency,
    notes: o.notes,
    lines: o.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      productId: l.productId,
      variantId: l.variantId,
      description: l.description,
      hsnSac: l.hsnSac,
      quantity: quantity(l.quantity),
      unitCost: money(l.unitCost),
      taxRateBasisPoints: l.taxRateBasisPoints,
      cessBasisPoints: l.cessBasisPoints,
      taxableAmount: money(l.taxableAmount),
      taxAmount: money(l.taxAmount),
      receivedQuantity: quantity(l.receivedQuantity),
      openQuantity: quantity(openQuantity(l)),
    })),
    taxBreakup: breakup(o.taxBreakup),
    totals: totals(o.totals),
    sentAt: isoOrNull(o.sentAt),
    closedAt: isoOrNull(o.closedAt),
    cancelledAt: isoOrNull(o.cancelledAt),
    cancelReason: o.cancelReason,
    version: o.version,
    createdAt: iso(o.createdAt),
    updatedAt: iso(o.updatedAt),
  };
}

export function toGoodsReceiptDto(r: GoodsReceiptProps): GoodsReceiptDto {
  return {
    id: r.id,
    organizationId: r.organizationId,
    number: r.number,
    vendorId: r.vendorId,
    purchaseOrderId: r.purchaseOrderId,
    locationId: r.locationId,
    receivedAt: iso(r.receivedAt),
    vendorReference: r.vendorReference,
    notes: r.notes,
    currency: r.currency,
    lines: r.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      purchaseOrderLineId: l.purchaseOrderLineId,
      productId: l.productId,
      variantId: l.variantId,
      description: l.description,
      hsnSac: l.hsnSac,
      quantity: quantity(l.quantity),
      unitCost: money(l.unitCost),
      value: money(l.value),
      batch: l.batch === null ? null : { ...l.batch },
      billedQuantity: quantity(l.billedQuantity),
      returnedQuantity: quantity(l.returnedQuantity),
    })),
    totalValue: money(r.totalValue),
    createdAt: iso(r.createdAt),
  };
}

export function toVendorBillDto(b: VendorBillProps, asOf: Date): VendorBillDto {
  return {
    id: b.id,
    organizationId: b.organizationId,
    number: b.number,
    vendorId: b.vendorId,
    vendorInvoiceNumber: b.vendorInvoiceNumber,
    purchaseOrderId: b.purchaseOrderId,
    billDate: iso(b.billDate),
    dueAt: isoOrNull(b.dueAt),
    supplierStateCode: b.taxContext.supplierStateCode,
    placeOfSupplyStateCode: b.taxContext.placeOfSupplyStateCode,
    reverseCharge: b.taxContext.reverseCharge,
    currency: b.currency,
    lines: b.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      kind: l.kind,
      goodsReceiptLineId: l.goodsReceiptLineId,
      productId: l.productId,
      variantId: l.variantId,
      expenseCategoryKey: l.expenseCategoryKey,
      description: l.description,
      hsnSac: l.hsnSac,
      quantity: l.quantity === null ? null : quantity(l.quantity),
      unitCost: l.unitCost === null ? null : money(l.unitCost),
      taxRateBasisPoints: l.taxRateBasisPoints,
      cessBasisPoints: l.cessBasisPoints,
      supplyType: l.supplyType,
      taxableAmount: money(l.taxableAmount),
      taxAmount: money(l.taxAmount),
      debitedQuantity: l.debitedQuantity === null ? null : quantity(l.debitedQuantity),
      debitedTaxable: money(l.debitedTaxable),
      debitedTax: money(l.debitedTax),
    })),
    taxBreakup: breakup(b.taxBreakup),
    totals: totals(b.totals),
    amountPaid: money(b.amountPaid),
    amountDebited: money(b.amountDebited),
    outstanding: money(
      b.status === 'draft' || b.status === 'void' ? Money.zero(b.currency) : outstandingOf(b),
    ),
    status: b.status,
    isOverdue: isOverdue(b, asOf),
    notes: b.notes,
    attachmentFileId: b.attachmentFileId,
    recordedAt: isoOrNull(b.recordedAt),
    voidedAt: isoOrNull(b.voidedAt),
    voidReason: b.voidReason,
    version: b.version,
    createdAt: iso(b.createdAt),
    updatedAt: iso(b.updatedAt),
  };
}

export function toVendorPaymentDto(p: VendorPaymentProps): VendorPaymentDto {
  return {
    id: p.id,
    organizationId: p.organizationId,
    groupId: p.groupId,
    vendorId: p.vendorId,
    billId: p.billId,
    amount: money(p.amount),
    method: p.method,
    bankAccountId: p.bankAccountId,
    reference: p.reference,
    paidAt: iso(p.paidAt),
    notes: p.notes,
    createdAt: iso(p.createdAt),
  };
}

export function toDebitNoteDto(n: DebitNoteProps): DebitNoteDto {
  return {
    id: n.id,
    organizationId: n.organizationId,
    number: n.number,
    billId: n.billId,
    vendorId: n.vendorId,
    issuedAt: iso(n.issuedAt),
    reason: n.reason,
    notes: n.notes,
    reverseCharge: n.reverseCharge,
    currency: n.currency,
    lines: n.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      billLineId: l.billLineId,
      kind: l.kind,
      productId: l.productId,
      variantId: l.variantId,
      expenseCategoryKey: l.expenseCategoryKey,
      description: l.description,
      quantity: l.quantity === null ? null : quantity(l.quantity),
      returnedQuantity: l.returnedQuantity === null ? null : quantity(l.returnedQuantity),
      locationId: l.locationId,
      taxableAmount: money(l.taxableAmount),
      taxAmount: money(l.taxAmount),
    })),
    taxBreakup: breakup(n.taxBreakup),
    totals: totals(n.totals),
    createdAt: iso(n.createdAt),
  };
}

export function toExpenseDto(e: ExpenseProps): ExpenseDto {
  return {
    id: e.id,
    organizationId: e.organizationId,
    number: e.number,
    categoryKey: e.categoryKey,
    description: e.description,
    vendorId: e.vendorId,
    payeeName: e.payeeName,
    branchId: e.branchId,
    at: iso(e.at),
    currency: e.currency,
    taxRateBasisPoints: e.taxRateBasisPoints,
    totals: totals(e.totals),
    taxBreakup: breakup(e.taxBreakup),
    method: e.method,
    paidFromAccountId: e.paidFromAccountId,
    reference: e.reference,
    receiptFileId: e.receiptFileId,
    recurringExpenseId: e.recurringExpenseId,
    occurrenceOn: e.occurrenceOn,
    createdAt: iso(e.createdAt),
  };
}

export function toExpenseCategoryDto(c: ExpenseCategoryProps): ExpenseCategoryDto {
  return { id: c.id, key: c.key, name: c.name, isSystem: c.isSystem, isActive: c.isActive };
}

export function toRecurringExpenseDto(r: RecurringExpenseProps): RecurringExpenseDto {
  return {
    id: r.id,
    organizationId: r.organizationId,
    name: r.name,
    categoryKey: r.categoryKey,
    description: r.description,
    vendorId: r.vendorId,
    branchId: r.branchId,
    currency: r.currency,
    taxRateBasisPoints: r.taxRateBasisPoints,
    totals: totals(r.totals),
    method: r.method,
    paidFromAccountId: r.paidFromAccountId,
    frequency: r.frequency,
    startOn: r.startOn,
    endOn: r.endOn,
    occurrencesRun: r.occurrencesRun,
    nextRunOn: r.nextRunOn,
    lastRunOn: r.lastRunOn,
    isActive: r.isActive,
    version: r.version,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  };
}

export function toPayablesSummaryDto(s: PayablesSummary): PayablesSummaryDto {
  const aging = Object.fromEntries(
    AGING_BUCKETS.map((b) => [b, money(s.aging[b])]),
  ) as PayablesSummaryDto['aging'];
  return {
    asOf: iso(s.asOf),
    currency: s.currency,
    openBillCount: s.openBillCount,
    overdueBillCount: s.overdueBillCount,
    outstanding: money(s.outstanding),
    overdue: money(s.overdue),
    dueSoon: money(s.dueSoon),
    dueSoonDays: s.dueSoonDays,
    aging,
    vendors: s.vendors.map((v) => ({
      vendorId: v.vendorId,
      vendorName: v.vendorName,
      billCount: v.billCount,
      outstanding: money(v.outstanding),
      overdue: money(v.overdue),
    })),
  };
}

export function toDueReminderDto(r: DueReminder): DueReminderDto {
  return {
    billId: r.bill.id,
    billNumber: r.bill.number ?? '',
    vendorId: r.bill.vendorId,
    stage: r.stage,
    dueAt: iso(r.bill.dueAt ?? r.bill.billDate),
    outstanding: money(outstandingOf(r.bill)),
  };
}
