import { z } from 'zod';
import { REMINDER_KINDS } from '../domain/reminders';
import { SHARE_CHANNELS } from '../domain/ports';
import { INVOICE_STATUSES } from '../domain/invoice-status';
import {
  BasisPointsSchema,
  DiscountSchema,
  HsnSacSchema,
  IdempotencyKeySchema,
  IsoDateTimeSchema,
  NonNegativeMoneySchema,
  PageInputSchema,
  PaymentMethodSchema,
  PositiveMoneySchema,
  QuantityDtoSchema,
  StateCodeSchema,
  SupplyTypeSchema,
  UuidSchema,
  VersionSchema,
} from './common';

/**
 * One line as the editor sends it. A line naming a variant takes its description, HSN/SAC, unit
 * price, tax rate and inclusive flag from the catalog snapshot unless the editor overrides them; a
 * free-text line (services, one-offs) states them itself.
 */
export const InvoiceLineInputSchema = z
  .object({
    id: UuidSchema.optional(),
    variantId: UuidSchema.nullable().optional(),
    productId: UuidSchema.nullable().optional(),
    description: z.string().trim().min(1).max(500).optional(),
    hsnSac: HsnSacSchema.nullable().optional(),
    quantity: QuantityDtoSchema,
    unitPrice: NonNegativeMoneySchema.optional(),
    priceIncludesTax: z.boolean().optional(),
    discount: DiscountSchema.nullable().optional(),
    taxRateBasisPoints: BasisPointsSchema.optional(),
    cessBasisPoints: BasisPointsSchema.optional(),
    supplyType: SupplyTypeSchema.optional(),
    batchId: UuidSchema.nullable().optional(),
  })
  .refine((l) => (l.variantId ?? null) !== null || (l.description !== undefined && l.unitPrice !== undefined), {
    message: 'a line without a product needs a description and a unit price',
  });
export type InvoiceLineInput = z.input<typeof InvoiceLineInputSchema>;

const DocumentFields = {
  branchId: UuidSchema.nullable().optional(),
  customerId: UuidSchema.nullable().optional(),
  placeOfSupplyStateCode: StateCodeSchema.nullable().optional(),
  reverseCharge: z.boolean().optional(),
  lines: z.array(InvoiceLineInputSchema).min(1).max(200),
  billDiscount: DiscountSchema.nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  terms: z.string().max(4000).nullable().optional(),
};

export const DocumentContentInputSchema = z.object(DocumentFields);
export type DocumentContentInput = z.input<typeof DocumentContentInputSchema>;

export const CreateDraftInvoiceInputSchema = z.object({
  id: UuidSchema.optional(),
  ...DocumentFields,
  paymentTermsDays: z.number().int().min(0).max(365).nullable().optional(),
});
export type CreateDraftInvoiceInput = z.input<typeof CreateDraftInvoiceInputSchema>;

export const UpdateDraftInvoiceInputSchema = CreateDraftInvoiceInputSchema.omit({ id: true }).extend({
  invoiceId: UuidSchema,
  expectedVersion: VersionSchema,
});
export type UpdateDraftInvoiceInput = z.input<typeof UpdateDraftInvoiceInputSchema>;

export const IssueInvoiceInputSchema = z.object({
  invoiceId: UuidSchema,
  idempotencyKey: IdempotencyKeySchema,
});
export type IssueInvoiceInput = z.input<typeof IssueInvoiceInputSchema>;

const ReasonSchema = z.string().trim().min(3).max(500);

export const VoidInvoiceInputSchema = z.object({
  invoiceId: UuidSchema,
  reason: ReasonSchema,
  expectedVersion: VersionSchema,
});
export type VoidInvoiceInput = z.input<typeof VoidInvoiceInputSchema>;

export const WriteOffInvoiceInputSchema = VoidInvoiceInputSchema;
export type WriteOffInvoiceInput = z.input<typeof WriteOffInvoiceInputSchema>;

export const RecordPaymentInputSchema = z.object({
  invoiceId: UuidSchema,
  amount: PositiveMoneySchema,
  method: PaymentMethodSchema.exclude(['credit']),
  reference: z.string().trim().max(100).nullable().optional(),
  bankAccountId: UuidSchema.nullable().optional(),
  receivedAt: IsoDateTimeSchema.optional(),
  idempotencyKey: IdempotencyKeySchema.nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});
export type RecordPaymentInput = z.input<typeof RecordPaymentInputSchema>;

export const RecordAdvanceInputSchema = RecordPaymentInputSchema.omit({ invoiceId: true }).extend({
  customerId: UuidSchema,
  branchId: UuidSchema.nullable().optional(),
});
export type RecordAdvanceInput = z.input<typeof RecordAdvanceInputSchema>;

export const AllocateAdvanceInputSchema = z.object({
  advanceId: UuidSchema,
  invoiceId: UuidSchema,
  amount: PositiveMoneySchema,
  idempotencyKey: IdempotencyKeySchema.nullable().optional(),
});
export type AllocateAdvanceInput = z.input<typeof AllocateAdvanceInputSchema>;

export const IssueCreditNoteInputSchema = z
  .object({
    invoiceId: UuidSchema,
    reason: ReasonSchema,
    returns: z
      .array(z.object({ invoiceLineId: UuidSchema, quantity: QuantityDtoSchema, restock: z.boolean().default(true) }))
      .max(200)
      .default([]),
    adjustments: z
      .array(
        z.object({
          invoiceLineId: UuidSchema,
          taxable: PositiveMoneySchema,
          description: z.string().trim().min(1).max(500).nullable().optional(),
        }),
      )
      .max(200)
      .default([]),
    idempotencyKey: IdempotencyKeySchema,
  })
  .refine((i) => i.returns.length + i.adjustments.length > 0, { message: 'return or adjust at least one line' });
export type IssueCreditNoteInput = z.input<typeof IssueCreditNoteInputSchema>;

export const CreateProformaInputSchema = CreateDraftInvoiceInputSchema;
export type CreateProformaInput = z.input<typeof CreateProformaInputSchema>;

export const ConvertToInvoiceInputSchema = z.object({
  sourceType: z.enum(['quotation', 'sales_order', 'proforma']),
  sourceId: UuidSchema,
  paymentTermsDays: z.number().int().min(0).max(365).nullable().optional(),
});
export type ConvertToInvoiceInput = z.input<typeof ConvertToInvoiceInputSchema>;

export const ShareInvoiceInputSchema = z.object({
  invoiceId: UuidSchema,
  channel: z.enum(SHARE_CHANNELS),
  to: z.string().trim().min(3).max(254),
  message: z.string().max(500).nullable().optional(),
});
export type ShareInvoiceInput = z.input<typeof ShareInvoiceInputSchema>;

export const BuildUpiIntentInputSchema = z.object({
  invoiceId: UuidSchema,
  payeeVpa: z.string().trim().min(3).max(320),
  payeeName: z.string().trim().min(1).max(99),
  merchantCode: z.string().regex(/^\d{4}$/).optional(),
});
export type BuildUpiIntentInput = z.input<typeof BuildUpiIntentInputSchema>;

export const InvoiceIdInputSchema = z.object({ invoiceId: UuidSchema });
export type InvoiceIdInput = z.input<typeof InvoiceIdInputSchema>;

export const QrCodeInputSchema = z.object({ code: z.string().trim().min(10).max(2000) });
export type QrCodeInput = z.input<typeof QrCodeInputSchema>;

export const ListInvoicesInputSchema = PageInputSchema.extend({
  statuses: z.array(z.enum(INVOICE_STATUSES)).max(6).nullable().optional(),
  customerId: UuidSchema.nullable().optional(),
  branchId: UuidSchema.nullable().optional(),
  isProforma: z.boolean().nullable().optional(),
  issuedFrom: IsoDateTimeSchema.nullable().optional(),
  issuedTo: IsoDateTimeSchema.nullable().optional(),
  search: z.string().trim().min(1).max(100).nullable().optional(),
});
export type ListInvoicesInput = z.input<typeof ListInvoicesInputSchema>;

export const ListMyInvoicesInputSchema = PageInputSchema.extend({
  organizationId: UuidSchema.nullable().optional(),
});
export type ListMyInvoicesInput = z.input<typeof ListMyInvoicesInputSchema>;

/** Other modules look an invoice up by exactly one key. */
export const InvoiceLookupInputSchema = z
  .object({
    invoiceId: UuidSchema.optional(),
    number: z.string().trim().min(1).max(60).optional(),
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  })
  .refine((i) => [i.invoiceId, i.number, i.fingerprint].filter((v) => v !== undefined).length === 1, {
    message: 'give exactly one of invoiceId, number, fingerprint',
  });
export type InvoiceLookupInput = z.input<typeof InvoiceLookupInputSchema>;

export const VerifyPurchaseInputSchema = z.object({ organizationId: UuidSchema, invoiceId: UuidSchema });
export type VerifyPurchaseInput = z.input<typeof VerifyPurchaseInputSchema>;

export const ReminderKindSchema = z.enum(REMINDER_KINDS);

/**
 * Orders call this when an order is delivered (or a paid online order confirmed). The lines come from
 * the `OrderPlaced` event sales keeps, or inline in `order` when the caller has them (orders does).
 * `stockAlreadyIssued`: the delivery issued the stock (ADR-0076), so the invoice must not.
 */
export const CreateInvoiceFromOrderInputSchema = z.object({
  orderId: UuidSchema,
  stockAlreadyIssued: z.boolean().default(false),
  order: z
    .object({
      orderNumber: z.string().trim().min(1).max(60),
      customerId: UuidSchema,
      branchId: UuidSchema.nullable(),
      placedAt: IsoDateTimeSchema,
      lines: z
        .array(
          z.object({
            productId: UuidSchema,
            variantId: UuidSchema.nullable(),
            quantity: QuantityDtoSchema,
            unitPrice: NonNegativeMoneySchema,
          }),
        )
        .min(1)
        .max(200),
    })
    .optional(),
});
export type CreateInvoiceFromOrderInput = z.input<typeof CreateInvoiceFromOrderInputSchema>;

export const PrintModelInputSchema = z.object({
  invoiceId: UuidSchema,
  /** When given, the model carries a UPI intent for what is due. */
  payeeVpa: z.string().trim().min(3).max(320).optional(),
  payeeName: z.string().trim().min(1).max(99).optional(),
});
export type PrintModelInput = z.input<typeof PrintModelInputSchema>;
