import { UNIT_CODES } from '@pravah/kernel';
import { z } from 'zod';
import {
  CHALLAN_PURPOSES,
  INVOICE_STATUSES,
  PAYMENT_METHODS,
  RECURRING_FREQUENCIES,
  SHARE_CHANNELS,
  SUPPLY_TYPES,
} from './types';

/**
 * Inputs the sales surfaces send, mirroring the sales module's contracts
 * (`packages/modules/sales/src/contracts/*-inputs.ts`) so the gateway forwards them unchanged once
 * the module is wired. Server Actions validate with these schemas; the module validates again.
 */
const Uuid = z.uuid();
const Version = z.number().int().positive();
const StateCode = z.string().regex(/^\d{2}$/);
const HsnSac = z.string().regex(/^\d{4,8}$/);
export const IdempotencyKeySchema = z.string().trim().min(8).max(100);
const Reason = z.string().trim().min(3).max(500);
const IsoDate = z.iso.date();
const IsoDateTime = z.iso.datetime({ offset: true });

export const MoneySchema = z.object({
  amount: z.string().regex(/^-?\d{1,18}$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
const PositiveMoney = MoneySchema.refine((m) => BigInt(m.amount) > 0n, 'AMOUNT_NOT_POSITIVE');
const NonNegativeMoney = MoneySchema.refine((m) => BigInt(m.amount) >= 0n, 'AMOUNT_NEGATIVE');

export const QuantitySchema = z.object({
  value: z.string().regex(/^\d{1,9}(\.\d{1,3})?$/),
  unit: z.enum(UNIT_CODES),
});

export const DiscountSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('percent'), basisPoints: z.number().int().min(0).max(10_000) }),
  z.object({ kind: z.literal('flat'), amount: NonNegativeMoney }),
]);

export const DocumentLineInputSchema = z
  .object({
    id: Uuid.optional(),
    variantId: Uuid.nullable().optional(),
    productId: Uuid.nullable().optional(),
    description: z.string().trim().min(1).max(500).optional(),
    hsnSac: HsnSac.nullable().optional(),
    quantity: QuantitySchema,
    unitPrice: NonNegativeMoney.optional(),
    priceIncludesTax: z.boolean().optional(),
    discount: DiscountSchema.nullable().optional(),
    taxRateBasisPoints: z.number().int().min(0).max(10_000).optional(),
    cessBasisPoints: z.number().int().min(0).max(10_000).optional(),
    supplyType: z.enum(SUPPLY_TYPES).optional(),
  })
  .refine(
    (line) =>
      (line.variantId ?? null) !== null ||
      (line.description !== undefined && line.unitPrice !== undefined),
    'LINE_NEEDS_DESCRIPTION',
  );
export type DocumentLineInput = z.input<typeof DocumentLineInputSchema>;

const DocumentFields = {
  branchId: Uuid.nullable().optional(),
  customerId: Uuid.nullable().optional(),
  placeOfSupplyStateCode: StateCode.nullable().optional(),
  reverseCharge: z.boolean().optional(),
  lines: z.array(DocumentLineInputSchema).min(1).max(200),
  billDiscount: DiscountSchema.nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  terms: z.string().max(4000).nullable().optional(),
};

export const DocumentContentSchema = z.object(DocumentFields);
export type DocumentContentInput = z.input<typeof DocumentContentSchema>;

export const DraftInvoiceInputSchema = z.object({
  ...DocumentFields,
  paymentTermsDays: z.number().int().min(0).max(365).nullable().optional(),
});
export type DraftInvoiceInput = z.input<typeof DraftInvoiceInputSchema>;

export const UpdateDraftInvoiceInputSchema = DraftInvoiceInputSchema.extend({
  invoiceId: Uuid,
  expectedVersion: Version,
});
export type UpdateDraftInvoiceInput = z.input<typeof UpdateDraftInvoiceInputSchema>;

export const InvoiceRefSchema = z.object({ invoiceId: Uuid });
export type InvoiceRef = z.input<typeof InvoiceRefSchema>;

export const IssueInvoiceInputSchema = z.object({
  invoiceId: Uuid,
  idempotencyKey: IdempotencyKeySchema,
});
export type IssueInvoiceInput = z.input<typeof IssueInvoiceInputSchema>;

export const VoidInvoiceInputSchema = z.object({
  invoiceId: Uuid,
  reason: Reason,
  expectedVersion: Version,
});
export type VoidInvoiceInput = z.input<typeof VoidInvoiceInputSchema>;

export const RecordPaymentInputSchema = z.object({
  invoiceId: Uuid,
  amount: PositiveMoney,
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().trim().max(100).nullable().optional(),
  bankAccountId: Uuid.nullable().optional(),
  receivedAt: IsoDateTime.optional(),
  idempotencyKey: IdempotencyKeySchema.nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});
export type RecordPaymentInput = z.input<typeof RecordPaymentInputSchema>;

export const IssueCreditNoteInputSchema = z
  .object({
    invoiceId: Uuid,
    reason: Reason,
    returns: z
      .array(z.object({ invoiceLineId: Uuid, quantity: QuantitySchema, restock: z.boolean() }))
      .max(200),
    adjustments: z
      .array(
        z.object({
          invoiceLineId: Uuid,
          taxable: PositiveMoney,
          description: z.string().trim().min(1).max(500).nullable().optional(),
        }),
      )
      .max(200),
    idempotencyKey: IdempotencyKeySchema,
  })
  .refine((input) => input.returns.length + input.adjustments.length > 0, 'CREDIT_NOTE_EMPTY');
export type IssueCreditNoteInput = z.input<typeof IssueCreditNoteInputSchema>;

export const ShareInvoiceInputSchema = z.object({
  invoiceId: Uuid,
  channel: z.enum(SHARE_CHANNELS),
  to: z.string().trim().min(3).max(254),
  message: z.string().max(500).nullable().optional(),
});
export type ShareInvoiceInput = z.input<typeof ShareInvoiceInputSchema>;

export const ConvertToInvoiceInputSchema = z.object({
  sourceType: z.enum(['quotation', 'sales_order', 'proforma']),
  sourceId: Uuid,
  paymentTermsDays: z.number().int().min(0).max(365).nullable().optional(),
});
export type ConvertToInvoiceInput = z.input<typeof ConvertToInvoiceInputSchema>;

export const CreateChallanInputSchema = z.object({
  purpose: z.enum(CHALLAN_PURPOSES),
  sourceType: z.enum(['sales_order', 'invoice']),
  sourceId: Uuid,
  notes: z.string().max(2000).nullable().optional(),
});
export type CreateChallanInput = z.input<typeof CreateChallanInputSchema>;

export const ListInvoicesInputSchema = z.object({
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().max(500).nullable().optional(),
  statuses: z.array(z.enum(INVOICE_STATUSES)).max(6).nullable().optional(),
  customerId: Uuid.nullable().optional(),
  isProforma: z.boolean().nullable().optional(),
  issuedFrom: IsoDateTime.nullable().optional(),
  issuedTo: IsoDateTime.nullable().optional(),
  search: z.string().trim().min(1).max(100).nullable().optional(),
});
export type ListInvoicesInput = z.input<typeof ListInvoicesInputSchema>;

export const PageInputSchema = z.object({
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().max(500).nullable().optional(),
});
export type PageInput = z.input<typeof PageInputSchema>;

export const DocumentRefSchema = z.object({ id: Uuid });
export type DocumentRef = z.input<typeof DocumentRefSchema>;

export const QuotationInputSchema = DocumentContentSchema.extend({
  validUntil: IsoDate.nullable().optional(),
});
export type QuotationInput = z.input<typeof QuotationInputSchema>;

export const UpdateQuotationInputSchema = QuotationInputSchema.extend({
  quotationId: Uuid,
  expectedVersion: Version,
});
export type UpdateQuotationInput = z.input<typeof UpdateQuotationInputSchema>;

export const QuotationActionSchema = z.object({ quotationId: Uuid, expectedVersion: Version });
export type QuotationAction = z.input<typeof QuotationActionSchema>;

export const RejectQuotationInputSchema = QuotationActionSchema.extend({
  reason: z.string().trim().max(500).nullable().optional(),
});
export type RejectQuotationInput = z.input<typeof RejectQuotationInputSchema>;

export const SalesOrderActionSchema = z.object({ salesOrderId: Uuid, expectedVersion: Version });
export type SalesOrderAction = z.input<typeof SalesOrderActionSchema>;

export const CancelSalesOrderInputSchema = SalesOrderActionSchema.extend({ reason: Reason });
export type CancelSalesOrderInput = z.input<typeof CancelSalesOrderInputSchema>;

export const RecurringInvoiceInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  customerId: Uuid,
  placeOfSupplyStateCode: StateCode.nullable().optional(),
  lines: z.array(DocumentLineInputSchema).min(1).max(200),
  paymentTermsDays: z.number().int().min(0).max(365).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  schedule: z.object({
    frequency: z.enum(RECURRING_FREQUENCIES),
    interval: z.number().int().min(1).max(12),
    startOn: IsoDate,
    endOn: IsoDate.nullable().optional(),
    maxRuns: z.number().int().min(1).max(1000).nullable().optional(),
  }),
  autoIssue: z.boolean(),
});
export type RecurringInvoiceInput = z.input<typeof RecurringInvoiceInputSchema>;

export const SetRecurringStatusInputSchema = z.object({
  recurringInvoiceId: Uuid,
  action: z.enum(['pause', 'resume']),
  expectedVersion: Version,
});
export type SetRecurringStatusInput = z.input<typeof SetRecurringStatusInputSchema>;
