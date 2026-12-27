import { z } from 'zod';
import { CHALLAN_PURPOSES, CHALLAN_STATUSES } from '../domain/challan';
import { INVOICE_SOURCE_TYPES } from '../domain/invoice';
import { INVOICE_STATUSES } from '../domain/invoice-status';
import { PAYMENT_KINDS } from '../domain/payment-record';
import { QUOTATION_STATUSES } from '../domain/quotation';
import { RECURRING_FREQUENCIES, RECURRING_STATUSES } from '../domain/recurring';
import { REDEMPTION_KINDS, REDEMPTION_TREATMENTS } from '../domain/redemption';
import { SALES_ORDER_STATUSES } from '../domain/sales-order';
import {
  BreakupRowDtoSchema,
  CustomerSnapshotDtoSchema,
  DiscountSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  MoneyDtoSchema,
  PaymentMethodSchema,
  QuantityDtoSchema,
  SupplyTypeSchema,
  TaxComponentDtoSchema,
  UuidSchema,
  pageDtoSchema,
} from './common';

export const DocumentLineDtoSchema = z.object({
  id: UuidSchema,
  lineNo: z.number().int().positive(),
  productId: UuidSchema.nullable(),
  variantId: UuidSchema.nullable(),
  categoryId: UuidSchema.nullable(),
  description: z.string(),
  hsnSac: z.string().nullable(),
  quantity: QuantityDtoSchema,
  unitPrice: MoneyDtoSchema,
  priceIncludesTax: z.boolean(),
  discount: DiscountSchema.nullable(),
  supplyType: SupplyTypeSchema,
  taxRateBasisPoints: z.number().int(),
  cessBasisPoints: z.number().int(),
  gross: MoneyDtoSchema,
  discountAmount: MoneyDtoSchema,
  taxableAmount: MoneyDtoSchema,
  taxes: z.array(TaxComponentDtoSchema),
  taxAmount: MoneyDtoSchema,
  total: MoneyDtoSchema,
});
export type DocumentLineDto = z.infer<typeof DocumentLineDtoSchema>;

export const DocumentTotalsDtoSchema = z.object({
  subtotal: MoneyDtoSchema,
  discountTotal: MoneyDtoSchema,
  taxableTotal: MoneyDtoSchema,
  taxTotal: MoneyDtoSchema,
  roundOff: MoneyDtoSchema,
  grandTotal: MoneyDtoSchema,
  taxBreakup: z.array(BreakupRowDtoSchema),
  amountInWords: z.string(),
  documentKind: z.enum(['tax_invoice', 'bill_of_supply']),
  isInterState: z.boolean(),
});

export const AppliedRewardDtoSchema = z.object({
  code: z.string(),
  kind: z.enum(REDEMPTION_KINDS),
  campaignId: z.string().nullable(),
  amount: MoneyDtoSchema,
  treatment: z.enum(REDEMPTION_TREATMENTS),
  reservationId: z.string(),
});

const PartySchema = {
  customerId: UuidSchema.nullable(),
  customer: CustomerSnapshotDtoSchema.nullable(),
  placeOfSupplyStateCode: z.string(),
  supplierStateCode: z.string(),
  reverseCharge: z.boolean(),
};

export const InvoiceDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  branchId: UuidSchema.nullable(),
  number: z.string().nullable(),
  fiscalYear: z.string().nullable(),
  status: z.enum(INVOICE_STATUSES),
  isProforma: z.boolean(),
  ...PartySchema,
  roundingPolicy: z.enum(['line', 'invoice']),
  currency: z.string(),
  lines: z.array(DocumentLineDtoSchema),
  billDiscount: DiscountSchema.nullable(),
  totals: DocumentTotalsDtoSchema,
  paid: MoneyDtoSchema,
  credited: MoneyDtoSchema,
  writtenOff: MoneyDtoSchema,
  outstanding: MoneyDtoSchema,
  refundDue: MoneyDtoSchema,
  issuedAt: IsoDateTimeSchema.nullable(),
  issueDate: IsoDateSchema.nullable(),
  dueAt: IsoDateTimeSchema.nullable(),
  paymentTermsDays: z.number().int().nullable(),
  notes: z.string().nullable(),
  terms: z.string().nullable(),
  fingerprint: z.string().nullable(),
  sourceType: z.enum(INVOICE_SOURCE_TYPES),
  sourceId: z.string().nullable(),
  appliedRewards: z.array(AppliedRewardDtoSchema),
  voidedAt: IsoDateTimeSchema.nullable(),
  voidReason: z.string().nullable(),
  version: z.number().int(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type InvoiceDto = z.infer<typeof InvoiceDtoSchema>;

export const InvoiceSummaryDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  branchId: UuidSchema.nullable(),
  number: z.string().nullable(),
  status: z.enum(INVOICE_STATUSES),
  isProforma: z.boolean(),
  customerId: UuidSchema.nullable(),
  customerName: z.string().nullable(),
  issuedAt: IsoDateTimeSchema.nullable(),
  dueAt: IsoDateTimeSchema.nullable(),
  grandTotal: MoneyDtoSchema,
  outstanding: MoneyDtoSchema,
  sourceType: z.enum(INVOICE_SOURCE_TYPES),
  createdAt: IsoDateTimeSchema,
});
export type InvoiceSummaryDto = z.infer<typeof InvoiceSummaryDtoSchema>;
export const InvoicePageDtoSchema = pageDtoSchema(InvoiceSummaryDtoSchema);
export type InvoicePageDto = z.infer<typeof InvoicePageDtoSchema>;

export const PaymentDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  invoiceId: UuidSchema.nullable(),
  customerId: UuidSchema.nullable(),
  kind: z.enum(PAYMENT_KINDS),
  method: PaymentMethodSchema,
  amount: MoneyDtoSchema,
  refunded: MoneyDtoSchema,
  unallocated: MoneyDtoSchema,
  change: MoneyDtoSchema,
  status: z.enum(['recorded', 'partially_refunded', 'refunded']),
  reference: z.string().nullable(),
  bankAccountId: z.string().nullable(),
  receivedAt: IsoDateTimeSchema,
  gatewayPaymentId: z.string().nullable(),
  cashSessionId: UuidSchema.nullable(),
});
export type PaymentDto = z.infer<typeof PaymentDtoSchema>;

export const PaymentOutcomeDtoSchema = z.object({ payment: PaymentDtoSchema, invoice: InvoiceDtoSchema });
export type PaymentOutcomeDto = z.infer<typeof PaymentOutcomeDtoSchema>;

export const CreditNoteDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  invoiceId: UuidSchema,
  invoiceNumber: z.string(),
  number: z.string().nullable(),
  customerId: UuidSchema.nullable(),
  reason: z.string(),
  reverseCharge: z.boolean(),
  lines: z.array(
    z.object({
      id: UuidSchema,
      lineNo: z.number().int(),
      kind: z.enum(['return', 'adjustment', 'rounding']),
      invoiceLineId: UuidSchema.nullable(),
      description: z.string(),
      hsnSac: z.string().nullable(),
      quantity: QuantityDtoSchema.nullable(),
      taxableAmount: MoneyDtoSchema,
      taxes: z.array(TaxComponentDtoSchema),
      taxAmount: MoneyDtoSchema,
      total: MoneyDtoSchema,
      restock: z.boolean(),
    }),
  ),
  subtotal: MoneyDtoSchema,
  taxTotal: MoneyDtoSchema,
  total: MoneyDtoSchema,
  taxBreakup: z.array(BreakupRowDtoSchema),
  issuedAt: IsoDateTimeSchema.nullable(),
  issueDate: IsoDateSchema.nullable(),
});
export type CreditNoteDto = z.infer<typeof CreditNoteDtoSchema>;

const CommercialDtoFields = {
  id: UuidSchema,
  organizationId: UuidSchema,
  branchId: UuidSchema.nullable(),
  number: z.string().nullable(),
  ...PartySchema,
  currency: z.string(),
  lines: z.array(DocumentLineDtoSchema),
  billDiscount: DiscountSchema.nullable(),
  totals: DocumentTotalsDtoSchema,
  notes: z.string().nullable(),
  terms: z.string().nullable(),
  version: z.number().int(),
  createdAt: IsoDateTimeSchema,
};

export const QuotationDtoSchema = z.object({
  ...CommercialDtoFields,
  status: z.enum(QUOTATION_STATUSES),
  validUntil: IsoDateSchema.nullable(),
  sentAt: IsoDateTimeSchema.nullable(),
  decidedAt: IsoDateTimeSchema.nullable(),
  rejectionReason: z.string().nullable(),
  convertedTo: z.object({ type: z.enum(['sales_order', 'invoice']), id: z.string() }).nullable(),
});
export type QuotationDto = z.infer<typeof QuotationDtoSchema>;

export const SalesOrderDtoSchema = z.object({
  ...CommercialDtoFields,
  status: z.enum(SALES_ORDER_STATUSES),
  quotationId: UuidSchema.nullable(),
  invoiceId: z.string().nullable(),
  confirmedAt: IsoDateTimeSchema.nullable(),
  fulfilledAt: IsoDateTimeSchema.nullable(),
  cancelledAt: IsoDateTimeSchema.nullable(),
  cancelReason: z.string().nullable(),
});
export type SalesOrderDto = z.infer<typeof SalesOrderDtoSchema>;

export const ChallanDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  branchId: UuidSchema.nullable(),
  number: z.string().nullable(),
  status: z.enum(CHALLAN_STATUSES),
  purpose: z.enum(CHALLAN_PURPOSES),
  customerId: UuidSchema.nullable(),
  customer: CustomerSnapshotDtoSchema.nullable(),
  sourceType: z.enum(['sales_order', 'invoice']).nullable(),
  sourceId: z.string().nullable(),
  lines: z.array(
    z.object({
      id: UuidSchema,
      lineNo: z.number().int(),
      productId: z.string().nullable(),
      variantId: z.string().nullable(),
      description: z.string(),
      hsnSac: z.string().nullable(),
      quantity: QuantityDtoSchema,
      value: MoneyDtoSchema.nullable(),
    }),
  ),
  notes: z.string().nullable(),
  issueDate: IsoDateSchema.nullable(),
  deliveredAt: IsoDateTimeSchema.nullable(),
  cancelledAt: IsoDateTimeSchema.nullable(),
  cancelReason: z.string().nullable(),
});
export type ChallanDto = z.infer<typeof ChallanDtoSchema>;

export const RecurringInvoiceDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  name: z.string(),
  customerId: UuidSchema,
  status: z.enum(RECURRING_STATUSES),
  frequency: z.enum(RECURRING_FREQUENCIES),
  interval: z.number().int(),
  startOn: IsoDateSchema,
  endOn: IsoDateSchema.nullable(),
  maxRuns: z.number().int().nullable(),
  autoIssue: z.boolean(),
  nextRunOn: IsoDateSchema.nullable(),
  runCount: z.number().int(),
  lastRunOn: IsoDateSchema.nullable(),
  lastInvoiceId: z.string().nullable(),
  lineCount: z.number().int(),
  version: z.number().int(),
});
export type RecurringInvoiceDto = z.infer<typeof RecurringInvoiceDtoSchema>;

const MethodAmountSchema = z.object({ method: PaymentMethodSchema, amount: MoneyDtoSchema });

export const CashCloseDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  branchId: UuidSchema,
  status: z.enum(['open', 'closed']),
  openingFloat: MoneyDtoSchema,
  openedAt: IsoDateTimeSchema,
  openedBy: z.string().nullable(),
  closedAt: IsoDateTimeSchema.nullable(),
  closedBy: z.string().nullable(),
  expected: z.array(MethodAmountSchema),
  counted: z.array(MethodAmountSchema),
  variance: z.array(MethodAmountSchema),
  varianceTotal: MoneyDtoSchema.nullable(),
  notes: z.string().nullable(),
  version: z.number().int(),
});
export type CashCloseDto = z.infer<typeof CashCloseDtoSchema>;

/** The POS receipt: the issued invoice, what was paid by which method, and the change. */
export const PosReceiptDtoSchema = z.object({
  invoice: InvoiceDtoSchema,
  payments: z.array(PaymentDtoSchema),
  change: MoneyDtoSchema,
  outstanding: MoneyDtoSchema,
  qr: z.object({ token: z.string(), link: z.string() }),
});
export type PosReceiptDto = z.infer<typeof PosReceiptDtoSchema>;

export const QrPayloadDtoSchema = z.object({ token: z.string(), link: z.string(), signature: z.string() });
export type QrPayloadDto = z.infer<typeof QrPayloadDtoSchema>;

/** What anyone holding the paper invoice sees after scanning: no contact details. */
export const InvoiceQrViewDtoSchema = z.object({
  organizationId: UuidSchema,
  invoiceId: UuidSchema,
  number: z.string(),
  status: z.enum(INVOICE_STATUSES),
  issueDate: IsoDateSchema,
  grandTotal: MoneyDtoSchema,
  outstanding: MoneyDtoSchema,
  customerId: UuidSchema.nullable(),
  lines: z.array(z.object({ description: z.string(), quantity: QuantityDtoSchema, total: MoneyDtoSchema })),
});
export type InvoiceQrViewDto = z.infer<typeof InvoiceQrViewDtoSchema>;

export const UpiIntentDtoSchema = z.object({ uri: z.string(), amount: MoneyDtoSchema, reference: z.string() });
export type UpiIntentDto = z.infer<typeof UpiIntentDtoSchema>;

export const InvoiceFactsDtoSchema = z.object({
  invoiceId: UuidSchema,
  organizationId: UuidSchema,
  branchId: UuidSchema.nullable(),
  number: z.string().nullable(),
  status: z.enum(INVOICE_STATUSES),
  customerId: UuidSchema.nullable(),
  issuedAt: IsoDateTimeSchema.nullable(),
  issueDate: IsoDateSchema.nullable(),
  dueAt: IsoDateTimeSchema.nullable(),
  grandTotal: MoneyDtoSchema,
  taxableTotal: MoneyDtoSchema,
  taxTotal: MoneyDtoSchema,
  paid: MoneyDtoSchema,
  outstanding: MoneyDtoSchema,
  fingerprint: z.string().nullable(),
  sourceType: z.enum(INVOICE_SOURCE_TYPES),
  sourceId: z.string().nullable(),
  appliedRewards: z.array(AppliedRewardDtoSchema),
  lines: z.array(
    z.object({
      lineId: z.string(),
      productId: z.string().nullable(),
      variantId: z.string().nullable(),
      categoryId: z.string().nullable(),
      description: z.string(),
      quantity: QuantityDtoSchema,
      unitPrice: MoneyDtoSchema,
      taxableAmount: MoneyDtoSchema,
      total: MoneyDtoSchema,
    }),
  ),
});
export type InvoiceFactsDto = z.infer<typeof InvoiceFactsDtoSchema>;

export const InvoiceOutstandingDtoSchema = z.object({
  invoiceId: UuidSchema,
  organizationId: UuidSchema,
  number: z.string().nullable(),
  customerId: UuidSchema.nullable(),
  status: z.enum(INVOICE_STATUSES),
  grandTotal: MoneyDtoSchema,
  outstanding: MoneyDtoSchema,
  dueAt: IsoDateTimeSchema.nullable(),
});
export type InvoiceOutstandingDto = z.infer<typeof InvoiceOutstandingDtoSchema>;

export const ProductHitDtoSchema = z.object({
  productId: UuidSchema,
  variantId: UuidSchema,
  name: z.string(),
  variantName: z.string().nullable(),
  sku: z.string().nullable(),
  barcode: z.string().nullable(),
  unit: z.string(),
  sellingPrice: MoneyDtoSchema,
  score: z.number(),
});
export type ProductHitDto = z.infer<typeof ProductHitDtoSchema>;

export const JobReportDtoSchema = z.object({
  processed: z.number().int(),
  succeeded: z.number().int(),
  failed: z.array(z.object({ id: z.string(), code: z.string() })),
});
export type JobReportDto = z.infer<typeof JobReportDtoSchema>;
