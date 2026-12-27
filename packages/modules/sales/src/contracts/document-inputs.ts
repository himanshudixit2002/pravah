import { z } from 'zod';
import { CHALLAN_PURPOSES } from '../domain/challan';
import { RECURRING_FREQUENCIES } from '../domain/recurring';
import {
  DiscountSchema,
  HsnSacSchema,
  IdempotencyKeySchema,
  IsoDateSchema,
  NonNegativeMoneySchema,
  PageInputSchema,
  PaymentMethodSchema,
  PositiveMoneySchema,
  QuantityDtoSchema,
  StateCodeSchema,
  UuidSchema,
  VersionSchema,
} from './common';
import { DocumentContentInputSchema, InvoiceLineInputSchema } from './invoice-inputs';

export const CreateQuotationInputSchema = DocumentContentInputSchema.extend({
  id: UuidSchema.optional(),
  validUntil: IsoDateSchema.nullable().optional(),
});
export type CreateQuotationInput = z.input<typeof CreateQuotationInputSchema>;

export const UpdateQuotationInputSchema = DocumentContentInputSchema.extend({
  quotationId: UuidSchema,
  expectedVersion: VersionSchema,
  validUntil: IsoDateSchema.nullable().optional(),
});
export type UpdateQuotationInput = z.input<typeof UpdateQuotationInputSchema>;

export const QuotationActionInputSchema = z.object({
  quotationId: UuidSchema,
  expectedVersion: VersionSchema,
});
export type QuotationActionInput = z.input<typeof QuotationActionInputSchema>;

export const RejectQuotationInputSchema = QuotationActionInputSchema.extend({
  reason: z.string().trim().max(500).nullable().optional(),
});
export type RejectQuotationInput = z.input<typeof RejectQuotationInputSchema>;

export const CreateSalesOrderInputSchema = DocumentContentInputSchema.extend({ id: UuidSchema.optional() });
export type CreateSalesOrderInput = z.input<typeof CreateSalesOrderInputSchema>;

export const SalesOrderActionInputSchema = z.object({
  salesOrderId: UuidSchema,
  expectedVersion: VersionSchema,
});
export type SalesOrderActionInput = z.input<typeof SalesOrderActionInputSchema>;

export const CancelSalesOrderInputSchema = SalesOrderActionInputSchema.extend({
  reason: z.string().trim().min(3).max(500),
});
export type CancelSalesOrderInput = z.input<typeof CancelSalesOrderInputSchema>;

export const CreateChallanInputSchema = z.object({
  id: UuidSchema.optional(),
  branchId: UuidSchema.nullable().optional(),
  customerId: UuidSchema.nullable().optional(),
  purpose: z.enum(CHALLAN_PURPOSES),
  sourceType: z.enum(['sales_order', 'invoice']).nullable().optional(),
  sourceId: UuidSchema.nullable().optional(),
  lines: z
    .array(
      z
        .object({
          variantId: UuidSchema.nullable().optional(),
          productId: UuidSchema.nullable().optional(),
          description: z.string().trim().min(1).max(500).optional(),
          hsnSac: HsnSacSchema.nullable().optional(),
          quantity: QuantityDtoSchema,
          value: NonNegativeMoneySchema.nullable().optional(),
        })
        .refine((l) => (l.variantId ?? null) !== null || l.description !== undefined, {
          message: 'a line without a product needs a description',
        }),
    )
    .min(1)
    .max(200),
  notes: z.string().max(2000).nullable().optional(),
});
export type CreateChallanInput = z.input<typeof CreateChallanInputSchema>;

export const UpdateChallanStatusInputSchema = z.discriminatedUnion('action', [
  z.object({ challanId: UuidSchema, action: z.literal('deliver') }),
  z.object({ challanId: UuidSchema, action: z.literal('cancel'), reason: z.string().trim().min(3).max(500) }),
]);
export type UpdateChallanStatusInput = z.input<typeof UpdateChallanStatusInputSchema>;

export const RecurringScheduleInputSchema = z.object({
  frequency: z.enum(RECURRING_FREQUENCIES),
  interval: z.number().int().min(1).max(12).default(1),
  startOn: IsoDateSchema,
  endOn: IsoDateSchema.nullable().optional(),
  maxRuns: z.number().int().min(1).max(1000).nullable().optional(),
});

export const CreateRecurringInvoiceInputSchema = z.object({
  id: UuidSchema.optional(),
  name: z.string().trim().min(1).max(120),
  customerId: UuidSchema,
  branchId: UuidSchema.nullable().optional(),
  placeOfSupplyStateCode: StateCodeSchema.nullable().optional(),
  reverseCharge: z.boolean().optional(),
  lines: z.array(InvoiceLineInputSchema).min(1).max(200),
  billDiscount: DiscountSchema.nullable().optional(),
  paymentTermsDays: z.number().int().min(0).max(365).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  terms: z.string().max(4000).nullable().optional(),
  schedule: RecurringScheduleInputSchema,
  autoIssue: z.boolean().default(false),
});
export type CreateRecurringInvoiceInput = z.input<typeof CreateRecurringInvoiceInputSchema>;

export const SetRecurringStatusInputSchema = z.object({
  recurringInvoiceId: UuidSchema,
  action: z.enum(['pause', 'resume']),
  expectedVersion: VersionSchema,
});
export type SetRecurringStatusInput = z.input<typeof SetRecurringStatusInputSchema>;

/** A POS cart line: a scanned or searched variant; price comes from the catalog. */
export const PosLineInputSchema = z.object({
  id: UuidSchema.optional(),
  variantId: UuidSchema,
  quantity: QuantityDtoSchema,
  discount: DiscountSchema.nullable().optional(),
});

export const TenderInputSchema = z.object({
  method: PaymentMethodSchema.exclude(['credit']),
  amount: PositiveMoneySchema,
  tendered: PositiveMoneySchema.nullable().optional(),
  reference: z.string().trim().max(100).nullable().optional(),
});

export const PosCheckoutInputSchema = z.object({
  invoiceId: UuidSchema.optional(),
  branchId: UuidSchema,
  cashSessionId: UuidSchema,
  customerId: UuidSchema.nullable().optional(),
  lines: z.array(PosLineInputSchema).min(1).max(200),
  billDiscount: DiscountSchema.nullable().optional(),
  /** Coupon and voucher codes the customer presented. */
  codes: z.array(z.string().trim().min(3).max(40)).max(5).default([]),
  tenders: z.array(TenderInputSchema).max(10),
  idempotencyKey: IdempotencyKeySchema,
  notes: z.string().max(500).nullable().optional(),
});
export type PosCheckoutInput = z.input<typeof PosCheckoutInputSchema>;

export const OpenCashSessionInputSchema = z.object({
  id: UuidSchema.optional(),
  branchId: UuidSchema,
  openingFloat: NonNegativeMoneySchema,
  notes: z.string().max(500).nullable().optional(),
});
export type OpenCashSessionInput = z.input<typeof OpenCashSessionInputSchema>;

export const CloseCashSessionInputSchema = z.object({
  sessionId: UuidSchema,
  counted: z
    .array(z.object({ method: PaymentMethodSchema.exclude(['credit']), amount: NonNegativeMoneySchema }))
    .max(10),
  notes: z.string().max(500).nullable().optional(),
  expectedVersion: VersionSchema,
});
export type CloseCashSessionInput = z.input<typeof CloseCashSessionInputSchema>;

export const ListCashSessionsInputSchema = PageInputSchema.extend({ branchId: UuidSchema.nullable().optional() });
export type ListCashSessionsInput = z.input<typeof ListCashSessionsInputSchema>;

export const SearchPosProductsInputSchema = z
  .object({
    query: z.string().trim().min(1).max(100).optional(),
    code: z.string().trim().min(1).max(64).optional(),
    limit: z.number().int().min(1).max(50).default(20),
  })
  .refine((i) => (i.query === undefined) !== (i.code === undefined), { message: 'give a search query or a code' });
export type SearchPosProductsInput = z.input<typeof SearchPosProductsInputSchema>;

export const DocumentIdInputSchema = z.object({ id: UuidSchema });
export type DocumentIdInput = z.input<typeof DocumentIdInputSchema>;

export const ListDocumentsInputSchema = PageInputSchema;
export type ListDocumentsInput = z.input<typeof ListDocumentsInputSchema>;

export const JobInputSchema = z.object({
  asOf: z.iso.datetime({ offset: true }).optional(),
  limit: z.number().int().min(1).max(1000).default(200),
});
export type JobInput = z.input<typeof JobInputSchema>;

export const PositiveAmountSchema = PositiveMoneySchema;
