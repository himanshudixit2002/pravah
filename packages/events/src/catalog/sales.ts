import { z } from 'zod';
import { defineEvent } from '../envelope';
import {
  IsoDateTimeSchema,
  MoneySchema,
  PaymentMethodSchema,
  QuantitySchema,
  TaxBreakupLineSchema,
  UuidSchema,
} from '../schemas';

export const InvoiceLineSchema = z.object({
  lineId: UuidSchema,
  productId: UuidSchema.nullable(),
  variantId: UuidSchema.nullable(),
  categoryId: UuidSchema.nullable(),
  description: z.string(),
  hsnSac: z.string().nullable(),
  quantity: QuantitySchema,
  unitPrice: MoneySchema,
  discount: MoneySchema,
  taxableAmount: MoneySchema,
  taxAmount: MoneySchema,
  total: MoneySchema,
});

export const InvoiceIssued = defineEvent(
  'InvoiceIssued',
  1,
  z.object({
    organizationId: UuidSchema,
    branchId: UuidSchema.nullable(),
    invoiceId: UuidSchema,
    invoiceNumber: z.string(),
    customerId: UuidSchema.nullable(),
    issuedAt: IsoDateTimeSchema,
    dueAt: IsoDateTimeSchema.nullable(),
    placeOfSupplyStateCode: z.string().nullable(),
    reverseCharge: z.boolean(),
    currency: z.string().length(3),
    subtotal: MoneySchema,
    discountTotal: MoneySchema,
    taxTotal: MoneySchema,
    roundOff: MoneySchema,
    grandTotal: MoneySchema,
    taxBreakup: z.array(TaxBreakupLineSchema),
    lines: z.array(InvoiceLineSchema),
    /** Rewards use the invoice fingerprint to detect duplicate claims. */
    fingerprint: z.string(),
  }),
);

export const InvoicePaymentRecorded = defineEvent(
  'InvoicePaymentRecorded',
  1,
  z.object({
    organizationId: UuidSchema,
    invoiceId: UuidSchema,
    paymentId: UuidSchema,
    customerId: UuidSchema.nullable(),
    amount: MoneySchema,
    method: PaymentMethodSchema,
    bankAccountId: UuidSchema.nullable(),
    remaining: MoneySchema,
    at: IsoDateTimeSchema,
  }),
);

export const InvoicePaid = defineEvent(
  'InvoicePaid',
  1,
  z.object({
    organizationId: UuidSchema,
    invoiceId: UuidSchema,
    customerId: UuidSchema.nullable(),
    paidAt: IsoDateTimeSchema,
    totalPaid: MoneySchema,
    methods: z.array(PaymentMethodSchema),
  }),
);

export const InvoiceOverdue = defineEvent(
  'InvoiceOverdue',
  1,
  z.object({
    organizationId: UuidSchema,
    invoiceId: UuidSchema,
    customerId: UuidSchema.nullable(),
    dueAt: IsoDateTimeSchema,
    outstanding: MoneySchema,
  }),
);

export const InvoiceVoided = defineEvent(
  'InvoiceVoided',
  1,
  z.object({
    organizationId: UuidSchema,
    invoiceId: UuidSchema,
    customerId: UuidSchema.nullable(),
    reason: z.string(),
    voidedAt: IsoDateTimeSchema,
    grandTotal: MoneySchema,
  }),
);

export const CreditNoteIssued = defineEvent(
  'CreditNoteIssued',
  1,
  z.object({
    organizationId: UuidSchema,
    creditNoteId: UuidSchema,
    creditNoteNumber: z.string(),
    invoiceId: UuidSchema,
    customerId: UuidSchema.nullable(),
    reason: z.string(),
    subtotal: MoneySchema,
    taxTotal: MoneySchema,
    total: MoneySchema,
    taxBreakup: z.array(TaxBreakupLineSchema),
    issuedAt: IsoDateTimeSchema,
  }),
);

/**
 * The unpaid balance of an invoice was written off (bad debt or a small residue). The write-off
 * settles the invoice, so `InvoicePaid` follows; accounting can book bad debts from this event.
 */
export const InvoiceWrittenOff = defineEvent(
  'InvoiceWrittenOff',
  1,
  z.object({
    organizationId: UuidSchema,
    invoiceId: UuidSchema,
    customerId: UuidSchema.nullable(),
    amount: MoneySchema,
    reason: z.string(),
    writtenOffAt: IsoDateTimeSchema,
  }),
);

/** End-of-day cash close of one branch's till: expected vs counted per payment method. */
export const CashSessionClosed = defineEvent(
  'CashSessionClosed',
  1,
  z.object({
    organizationId: UuidSchema,
    branchId: UuidSchema,
    cashSessionId: UuidSchema,
    openedAt: IsoDateTimeSchema,
    closedAt: IsoDateTimeSchema,
    openingFloat: MoneySchema,
    expected: z.array(z.object({ method: PaymentMethodSchema, amount: MoneySchema })),
    counted: z.array(z.object({ method: PaymentMethodSchema, amount: MoneySchema })),
    /** Counted minus expected over every method; negative is a shortage. */
    variance: MoneySchema,
  }),
);

export const salesEvents = {
  InvoiceIssued,
  InvoicePaymentRecorded,
  InvoicePaid,
  InvoiceOverdue,
  InvoiceVoided,
  CreditNoteIssued,
  InvoiceWrittenOff,
  CashSessionClosed,
} as const;
