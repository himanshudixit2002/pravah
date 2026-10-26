import { asId } from '@pravah/kernel';
import { z } from 'zod';
import { type DebitNoteProps } from '../../domain/debit-note';
import { type VendorPaymentProps } from '../../domain/payment';
import {
  BILL_LINE_KINDS,
  DEBIT_NOTE_REASONS,
  PAYMENT_METHODS,
  SUPPLY_TYPES,
  VENDOR_BILL_STATUSES,
} from '../../domain/types';
import { type VendorBillProps } from '../../domain/vendor-bill';
import {
  Big,
  BigOrNull,
  BreakupJson,
  Timestamp,
  Uuid,
  breakupJson,
  instant,
  instantOrNull,
  iso,
  isoOrNull,
  minor,
  money,
  quantity,
  quantityOrNull,
  toBreakup,
  totalsOf,
} from './rows-common';

export const BillLineRowSchema = z.object({
  id: Uuid,
  line_no: z.number().int(),
  kind: z.enum(BILL_LINE_KINDS),
  goods_receipt_line_id: Uuid.nullable(),
  product_id: Uuid.nullable(),
  variant_id: Uuid.nullable(),
  expense_category_key: z.string().nullable(),
  description: z.string(),
  hsn_sac: z.string().nullable(),
  unit: z.string().nullable(),
  quantity_scaled: BigOrNull,
  unit_cost_minor: BigOrNull,
  currency: z.string().length(3),
  tax_rate_bp: z.number().int(),
  cess_bp: z.number().int(),
  supply_type: z.enum(SUPPLY_TYPES),
  taxable_minor: Big,
  tax_minor: Big,
  debited_scaled: BigOrNull,
  debited_taxable_minor: Big,
  debited_tax_minor: Big,
});

export const BillRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  number: z.string().nullable(),
  vendor_id: Uuid,
  vendor_invoice_number: z.string().nullable(),
  purchase_order_id: Uuid.nullable(),
  bill_date: Timestamp,
  due_at: Timestamp.nullable(),
  supplier_state_code: z.string().nullable(),
  place_of_supply_state_code: z.string().nullable(),
  charges_gst: z.boolean(),
  reverse_charge: z.boolean(),
  currency: z.string().length(3),
  subtotal_minor: Big,
  tax_total_minor: Big,
  total_minor: Big,
  payable_minor: Big,
  paid_minor: Big,
  debited_minor: Big,
  tax_breakup: BreakupJson,
  status: z.enum(VENDOR_BILL_STATUSES),
  notes: z.string().nullable(),
  attachment_file_id: Uuid.nullable(),
  recorded_at: Timestamp.nullable(),
  voided_at: Timestamp.nullable(),
  void_reason: z.string().nullable(),
  version: z.number().int(),
  created_at: Timestamp,
  updated_at: Timestamp,
  lines: z.array(BillLineRowSchema),
  reminders: z
    .array(z.object({ stage: z.enum(['due_soon', 'overdue']), reminded_at: Timestamp }))
    .optional(),
});
export type BillRow = z.output<typeof BillRowSchema>;

export function toBill(row: BillRow): VendorBillProps {
  const reminded = (stage: 'due_soon' | 'overdue') => {
    const found = row.reminders?.find((r) => r.stage === stage);
    return found === undefined ? null : instant(found.reminded_at);
  };
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    number: row.number,
    vendorId: asId(row.vendor_id),
    vendorInvoiceNumber: row.vendor_invoice_number,
    purchaseOrderId: row.purchase_order_id === null ? null : asId(row.purchase_order_id),
    billDate: instant(row.bill_date),
    dueAt: instantOrNull(row.due_at),
    taxContext: {
      supplierStateCode: row.supplier_state_code,
      placeOfSupplyStateCode: row.place_of_supply_state_code,
      chargesGst: row.charges_gst,
      reverseCharge: row.reverse_charge,
    },
    currency: row.currency,
    lines: [...row.lines]
      .sort((a, b) => a.line_no - b.line_no)
      .map((l) => ({
        id: asId(l.id),
        lineNo: l.line_no,
        kind: l.kind,
        goodsReceiptLineId: l.goods_receipt_line_id === null ? null : asId(l.goods_receipt_line_id),
        productId: l.product_id === null ? null : asId(l.product_id),
        variantId: l.variant_id === null ? null : asId(l.variant_id),
        expenseCategoryKey: l.expense_category_key,
        description: l.description,
        hsnSac: l.hsn_sac,
        quantity: quantityOrNull(l.quantity_scaled, l.unit),
        unitCost: l.unit_cost_minor === null ? null : money(l.unit_cost_minor, l.currency),
        taxRateBasisPoints: l.tax_rate_bp,
        cessBasisPoints: l.cess_bp,
        supplyType: l.supply_type,
        taxableAmount: money(l.taxable_minor, l.currency),
        taxAmount: money(l.tax_minor, l.currency),
        debitedQuantity: quantityOrNull(l.debited_scaled, l.unit),
        debitedTaxable: money(l.debited_taxable_minor, l.currency),
        debitedTax: money(l.debited_tax_minor, l.currency),
      })),
    taxBreakup: toBreakup(row.tax_breakup),
    totals: totalsOf(row.subtotal_minor, row.tax_total_minor, row.payable_minor, row.currency),
    notes: row.notes,
    attachmentFileId: row.attachment_file_id === null ? null : asId(row.attachment_file_id),
    status: row.status,
    amountPaid: money(row.paid_minor, row.currency),
    amountDebited: money(row.debited_minor, row.currency),
    recordedAt: instantOrNull(row.recorded_at),
    voidedAt: instantOrNull(row.voided_at),
    voidReason: row.void_reason,
    dueSoonRemindedAt: reminded('due_soon'),
    overdueRemindedAt: reminded('overdue'),
    version: row.version,
    createdAt: instant(row.created_at),
    updatedAt: instant(row.updated_at),
  };
}

/** `p_bill` of `purchasing_record_bill`. */
export function billPayload(b: VendorBillProps): Record<string, unknown> {
  return {
    id: b.id,
    vendorId: b.vendorId,
    vendorInvoiceNumber: b.vendorInvoiceNumber,
    purchaseOrderId: b.purchaseOrderId,
    billDate: iso(b.billDate),
    dueAt: isoOrNull(b.dueAt),
    supplierStateCode: b.taxContext.supplierStateCode,
    placeOfSupplyStateCode: b.taxContext.placeOfSupplyStateCode,
    chargesGst: b.taxContext.chargesGst,
    reverseCharge: b.taxContext.reverseCharge,
    currency: b.currency,
    subtotalMinor: minor(b.totals.subtotal),
    taxTotalMinor: minor(b.totals.taxTotal),
    totalMinor: minor(b.totals.total),
    payableMinor: minor(b.totals.amountPayable),
    taxBreakup: breakupJson(b.taxBreakup),
    notes: b.notes,
    attachmentFileId: b.attachmentFileId,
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
      unit: l.quantity?.unit ?? null,
      quantityScaled: l.quantity === null ? null : l.quantity.scaled.toString(),
      unitCostMinor: l.unitCost === null ? null : minor(l.unitCost),
      taxRateBasisPoints: l.taxRateBasisPoints,
      cessBasisPoints: l.cessBasisPoints,
      supplyType: l.supplyType,
      taxableMinor: minor(l.taxableAmount),
      taxMinor: minor(l.taxAmount),
    })),
  };
}

export const NoteLineRowSchema = z.object({
  id: Uuid,
  line_no: z.number().int(),
  bill_line_id: Uuid,
  kind: z.enum(BILL_LINE_KINDS),
  goods_receipt_line_id: Uuid.nullable(),
  product_id: Uuid.nullable(),
  variant_id: Uuid.nullable(),
  expense_category_key: z.string().nullable(),
  description: z.string(),
  unit: z.string().nullable(),
  quantity_scaled: BigOrNull,
  returned_scaled: BigOrNull,
  location_id: Uuid.nullable(),
  tax_rate_bp: z.number().int(),
  cess_bp: z.number().int(),
  supply_type: z.enum(SUPPLY_TYPES),
  currency: z.string().length(3),
  taxable_minor: Big,
  tax_minor: Big,
});

export const NoteRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  number: z.string(),
  bill_id: Uuid,
  vendor_id: Uuid,
  issued_at: Timestamp,
  reason: z.enum(DEBIT_NOTE_REASONS),
  notes: z.string().nullable(),
  reverse_charge: z.boolean(),
  currency: z.string().length(3),
  subtotal_minor: Big,
  tax_total_minor: Big,
  total_minor: Big,
  applied_minor: Big,
  tax_breakup: BreakupJson,
  created_at: Timestamp,
  lines: z.array(NoteLineRowSchema),
});
export type NoteRow = z.output<typeof NoteRowSchema>;

export function toNote(row: NoteRow): DebitNoteProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    number: row.number,
    billId: asId(row.bill_id),
    vendorId: asId(row.vendor_id),
    issuedAt: instant(row.issued_at),
    reason: row.reason,
    notes: row.notes,
    reverseCharge: row.reverse_charge,
    currency: row.currency,
    lines: [...row.lines]
      .sort((a, b) => a.line_no - b.line_no)
      .map((l) => {
        const unit = l.unit ?? 'unit';
        return {
          id: asId(l.id),
          lineNo: l.line_no,
          billLineId: asId(l.bill_line_id),
          kind: l.kind,
          goodsReceiptLineId:
            l.goods_receipt_line_id === null ? null : asId(l.goods_receipt_line_id),
          productId: l.product_id === null ? null : asId(l.product_id),
          variantId: l.variant_id === null ? null : asId(l.variant_id),
          expenseCategoryKey: l.expense_category_key,
          description: l.description,
          quantity: l.quantity_scaled === null ? null : quantity(l.quantity_scaled, unit),
          returnedQuantity: l.returned_scaled === null ? null : quantity(l.returned_scaled, unit),
          locationId: l.location_id === null ? null : asId(l.location_id),
          taxRateBasisPoints: l.tax_rate_bp,
          cessBasisPoints: l.cess_bp,
          supplyType: l.supply_type,
          taxableAmount: money(l.taxable_minor, l.currency),
          taxAmount: money(l.tax_minor, l.currency),
        };
      }),
    taxBreakup: toBreakup(row.tax_breakup),
    totals: totalsOf(row.subtotal_minor, row.tax_total_minor, row.applied_minor, row.currency),
    createdAt: instant(row.created_at),
  };
}

/** `p_note` of `purchasing_issue_debit_note`. */
export function notePayload(n: DebitNoteProps): Record<string, unknown> {
  return {
    id: n.id,
    billId: n.billId,
    issuedAt: iso(n.issuedAt),
    reason: n.reason,
    notes: n.notes,
    currency: n.currency,
    subtotalMinor: minor(n.totals.subtotal),
    taxTotalMinor: minor(n.totals.taxTotal),
    totalMinor: minor(n.totals.total),
    appliedMinor: minor(n.totals.amountPayable),
    taxBreakup: breakupJson(n.taxBreakup),
    lines: n.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      billLineId: l.billLineId,
      quantityScaled: l.quantity === null ? null : l.quantity.scaled.toString(),
      returnedScaled: l.returnedQuantity === null ? null : l.returnedQuantity.scaled.toString(),
      taxableMinor: minor(l.taxableAmount),
      taxMinor: minor(l.taxAmount),
    })),
  };
}

export const PaymentRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  group_id: Uuid,
  vendor_id: Uuid,
  bill_id: Uuid,
  amount_minor: Big,
  currency: z.string().length(3),
  method: z.enum(PAYMENT_METHODS),
  bank_account_id: Uuid.nullable(),
  reference: z.string().nullable(),
  paid_at: Timestamp,
  notes: z.string().nullable(),
  created_at: Timestamp,
});

export function toPayment(row: z.output<typeof PaymentRowSchema>): VendorPaymentProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    groupId: asId(row.group_id),
    vendorId: asId(row.vendor_id),
    billId: asId(row.bill_id),
    amount: money(row.amount_minor, row.currency),
    method: row.method,
    bankAccountId: row.bank_account_id === null ? null : asId(row.bank_account_id),
    reference: row.reference,
    paidAt: instant(row.paid_at),
    notes: row.notes,
    createdAt: instant(row.created_at),
  };
}

/** `p_payment` of `purchasing_record_payment` (every row shares vendor, method and date). */
export function paymentPayload(payments: readonly VendorPaymentProps[]): Record<string, unknown> {
  const first = payments[0];
  return {
    groupId: first?.groupId ?? null,
    vendorId: first?.vendorId ?? null,
    method: first?.method ?? null,
    bankAccountId: first?.bankAccountId ?? null,
    reference: first?.reference ?? null,
    paidAt: first === undefined ? null : iso(first.paidAt),
    notes: first?.notes ?? null,
    currency: first?.amount.currency.code ?? 'INR',
    allocations: payments.map((p) => ({
      id: p.id,
      billId: p.billId,
      amountMinor: minor(p.amount),
    })),
  };
}
