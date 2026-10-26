import { z } from 'zod';
import { defineEvent } from '../envelope';
import {
  IsoDateTimeSchema,
  MoneySchema,
  QuantitySchema,
  TaxBreakupLineSchema,
  UuidSchema,
} from '../schemas';

export const VendorBillRecorded = defineEvent(
  'VendorBillRecorded',
  1,
  z.object({
    organizationId: UuidSchema,
    billId: UuidSchema,
    billNumber: z.string(),
    vendorId: UuidSchema,
    billDate: IsoDateTimeSchema,
    dueAt: IsoDateTimeSchema.nullable(),
    subtotal: MoneySchema,
    taxTotal: MoneySchema,
    total: MoneySchema,
    taxBreakup: z.array(TaxBreakupLineSchema),
    lines: z.array(
      z.object({
        kind: z.enum(['inventory', 'expense', 'asset']),
        productId: UuidSchema.nullable(),
        expenseCategoryKey: z.string().nullable(),
        description: z.string(),
        quantity: QuantitySchema.nullable(),
        taxableAmount: MoneySchema,
        taxAmount: MoneySchema,
      }),
    ),
    reverseCharge: z.boolean(),
  }),
);

export const VendorBillPaid = defineEvent(
  'VendorBillPaid',
  1,
  z.object({
    organizationId: UuidSchema,
    billId: UuidSchema,
    vendorId: UuidSchema,
    paymentId: UuidSchema,
    amount: MoneySchema,
    bankAccountId: UuidSchema.nullable(),
    paidAt: IsoDateTimeSchema,
  }),
);

export const ExpenseRecorded = defineEvent(
  'ExpenseRecorded',
  1,
  z.object({
    organizationId: UuidSchema,
    expenseId: UuidSchema,
    categoryKey: z.string(),
    amount: MoneySchema,
    taxAmount: MoneySchema,
    paidFromAccountId: UuidSchema.nullable(),
    at: IsoDateTimeSchema,
    receiptFileId: UuidSchema.nullable(),
  }),
);

export const GoodsReceived = defineEvent(
  'GoodsReceived',
  1,
  z.object({
    organizationId: UuidSchema,
    receiptId: UuidSchema,
    purchaseOrderId: UuidSchema.nullable(),
    locationId: UuidSchema,
    lines: z.array(
      z.object({
        productId: UuidSchema,
        variantId: UuidSchema.nullable(),
        quantity: QuantitySchema,
        unitCost: MoneySchema,
      }),
    ),
    receivedAt: IsoDateTimeSchema,
  }),
);

/**
 * A recorded bill was voided before any payment or debit note touched it. Consumers reverse what
 * they derived from `VendorBillRecorded` (the journal posted against the bill, the GST ledger row).
 */
export const VendorBillVoided = defineEvent(
  'VendorBillVoided',
  1,
  z.object({
    organizationId: UuidSchema,
    billId: UuidSchema,
    billNumber: z.string(),
    vendorId: UuidSchema,
    reason: z.string(),
    voidedAt: IsoDateTimeSchema,
    total: MoneySchema,
  }),
);

/**
 * A debit note reduced what the business owes on a recorded bill: a price difference, a discount,
 * or goods returned to the vendor (`returnedQuantity`, the stock already left through inventory).
 * Under reverse charge the note reduces the payable by its taxable value and the self-assessed tax
 * by its tax, mirroring `VendorBillRecorded`.
 */
export const DebitNoteIssued = defineEvent(
  'DebitNoteIssued',
  1,
  z.object({
    organizationId: UuidSchema,
    debitNoteId: UuidSchema,
    debitNoteNumber: z.string(),
    billId: UuidSchema,
    vendorId: UuidSchema,
    reason: z.string(),
    issuedAt: IsoDateTimeSchema,
    subtotal: MoneySchema,
    taxTotal: MoneySchema,
    total: MoneySchema,
    taxBreakup: z.array(TaxBreakupLineSchema),
    lines: z.array(
      z.object({
        kind: z.enum(['inventory', 'expense', 'asset']),
        productId: UuidSchema.nullable(),
        variantId: UuidSchema.nullable(),
        expenseCategoryKey: z.string().nullable(),
        description: z.string(),
        quantity: QuantitySchema.nullable(),
        returnedQuantity: QuantitySchema.nullable(),
        taxableAmount: MoneySchema,
        taxAmount: MoneySchema,
      }),
    ),
    reverseCharge: z.boolean(),
  }),
);

/**
 * Payables reminder: an unpaid bill falls due soon (`overdue: false`) or is past due
 * (`overdue: true`). Emitted at most once per bill and stage by the reminders job.
 */
export const VendorBillDue = defineEvent(
  'VendorBillDue',
  1,
  z.object({
    organizationId: UuidSchema,
    billId: UuidSchema,
    billNumber: z.string(),
    vendorId: UuidSchema,
    dueAt: IsoDateTimeSchema,
    outstanding: MoneySchema,
    overdue: z.boolean(),
  }),
);

export const purchasingEvents = {
  VendorBillRecorded,
  VendorBillPaid,
  VendorBillVoided,
  DebitNoteIssued,
  VendorBillDue,
  ExpenseRecorded,
  GoodsReceived,
} as const;
