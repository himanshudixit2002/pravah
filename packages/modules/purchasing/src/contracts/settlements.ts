import { z } from 'zod';
import { AGING_BUCKETS } from '../domain/payables';
import {
  BILL_LINE_KINDS,
  DEBIT_NOTE_REASONS,
  PAYMENT_METHODS,
  PURCHASING_LIMITS,
} from '../domain/types';
import {
  IdempotencyKeySchema,
  IsoDateTimeSchema,
  MoneyDtoSchema,
  MoneyInputSchema,
  NotesSchema,
  QuantityDtoSchema,
  QuantityStringSchema,
  ReferenceSchema,
  TaxBreakupDtoSchema,
  TotalsDtoSchema,
  UuidSchema,
  lines,
  pageInputShape,
  pageSchema,
} from './common';

export const PaymentAllocationInputSchema = z.object({
  billId: UuidSchema,
  amount: MoneyInputSchema,
});

/** Pay named bills (`allocations`) or an amount spread over the vendor's oldest due bills. */
export const RecordVendorPaymentInputSchema = z
  .object({
    vendorId: UuidSchema,
    paidAt: IsoDateTimeSchema.optional(),
    method: z.enum(PAYMENT_METHODS),
    /** Accounting bank account; omitted or null means cash. */
    bankAccountId: UuidSchema.nullable().optional(),
    reference: ReferenceSchema.nullable().optional(),
    notes: NotesSchema.nullable().optional(),
    allocations: z
      .array(PaymentAllocationInputSchema)
      .min(1)
      .max(PURCHASING_LIMITS.maxAllocations)
      .optional(),
    amount: MoneyInputSchema.optional(),
    idempotencyKey: IdempotencyKeySchema.optional(),
  })
  .refine((p) => (p.allocations === undefined) !== (p.amount === undefined), {
    message: 'give allocations or an amount',
    path: ['allocations'],
  });
export type RecordVendorPaymentInput = z.input<typeof RecordVendorPaymentInputSchema>;

export const DebitNoteLineInputSchema = z
  .object({
    billLineId: UuidSchema,
    quantity: QuantityStringSchema.optional(),
    amount: MoneyInputSchema.optional(),
  })
  .refine(
    (l) => (l.quantity === undefined) !== (l.amount === undefined),
    'give a quantity or an amount',
  );

export const IssueDebitNoteInputSchema = z.object({
  billId: UuidSchema,
  reason: z.enum(DEBIT_NOTE_REASONS),
  issuedAt: IsoDateTimeSchema.optional(),
  notes: NotesSchema.nullable().optional(),
  lines: lines(DebitNoteLineInputSchema),
  idempotencyKey: IdempotencyKeySchema.optional(),
});
export type IssueDebitNoteInput = z.input<typeof IssueDebitNoteInputSchema>;

/** Goods sent back: quantities of stock lines; the debit note and the stock movement are one write. */
export const ReturnToVendorInputSchema = z.object({
  billId: UuidSchema,
  issuedAt: IsoDateTimeSchema.optional(),
  notes: NotesSchema.nullable().optional(),
  lines: lines(z.object({ billLineId: UuidSchema, quantity: QuantityStringSchema })),
  idempotencyKey: IdempotencyKeySchema.optional(),
});
export type ReturnToVendorInput = z.input<typeof ReturnToVendorInputSchema>;

export const ListDebitNotesInputSchema = z.object({
  billId: UuidSchema.nullable().optional(),
  vendorId: UuidSchema.nullable().optional(),
  ...pageInputShape,
});
export type ListDebitNotesInput = z.input<typeof ListDebitNotesInputSchema>;

export const ListVendorPaymentsInputSchema = z.object({
  vendorId: UuidSchema.nullable().optional(),
  billId: UuidSchema.nullable().optional(),
  ...pageInputShape,
});
export type ListVendorPaymentsInput = z.input<typeof ListVendorPaymentsInputSchema>;

export const GetPayablesSummaryInputSchema = z.object({
  asOf: IsoDateTimeSchema.optional(),
  dueSoonDays: z.number().int().min(1).max(90).optional(),
  topVendors: z.number().int().min(1).max(20).optional(),
});
export type GetPayablesSummaryInput = z.input<typeof GetPayablesSummaryInputSchema>;

export const RemindPayablesDueInputSchema = z.object({
  asOf: IsoDateTimeSchema.optional(),
  dueSoonDays: z.number().int().min(1).max(PURCHASING_LIMITS.maxDueSoonDays).optional(),
  limit: z.number().int().min(1).max(PURCHASING_LIMITS.maxBatchSize).optional(),
});
export type RemindPayablesDueInput = z.input<typeof RemindPayablesDueInputSchema>;

export const VendorPaymentDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  groupId: UuidSchema,
  vendorId: UuidSchema,
  billId: UuidSchema,
  amount: MoneyDtoSchema,
  method: z.enum(PAYMENT_METHODS),
  bankAccountId: UuidSchema.nullable(),
  reference: z.string().nullable(),
  paidAt: IsoDateTimeSchema,
  notes: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type VendorPaymentDto = z.infer<typeof VendorPaymentDtoSchema>;
export const VendorPaymentPageDtoSchema = pageSchema(VendorPaymentDtoSchema);
export type VendorPaymentPageDto = z.infer<typeof VendorPaymentPageDtoSchema>;

export const DebitNoteDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  number: z.string().nullable(),
  billId: UuidSchema,
  vendorId: UuidSchema,
  issuedAt: IsoDateTimeSchema,
  reason: z.enum(DEBIT_NOTE_REASONS),
  notes: z.string().nullable(),
  reverseCharge: z.boolean(),
  currency: z.string(),
  lines: z.array(
    z.object({
      id: UuidSchema,
      lineNo: z.number().int(),
      billLineId: UuidSchema,
      kind: z.enum(BILL_LINE_KINDS),
      productId: UuidSchema.nullable(),
      variantId: UuidSchema.nullable(),
      expenseCategoryKey: z.string().nullable(),
      description: z.string(),
      quantity: QuantityDtoSchema.nullable(),
      returnedQuantity: QuantityDtoSchema.nullable(),
      locationId: UuidSchema.nullable(),
      taxableAmount: MoneyDtoSchema,
      taxAmount: MoneyDtoSchema,
    }),
  ),
  taxBreakup: z.array(TaxBreakupDtoSchema),
  totals: TotalsDtoSchema,
  createdAt: IsoDateTimeSchema,
});
export type DebitNoteDto = z.infer<typeof DebitNoteDtoSchema>;
export const DebitNotePageDtoSchema = pageSchema(DebitNoteDtoSchema);
export type DebitNotePageDto = z.infer<typeof DebitNotePageDtoSchema>;

export const PayablesSummaryDtoSchema = z.object({
  asOf: IsoDateTimeSchema,
  currency: z.string(),
  openBillCount: z.number().int(),
  overdueBillCount: z.number().int(),
  outstanding: MoneyDtoSchema,
  overdue: MoneyDtoSchema,
  dueSoon: MoneyDtoSchema,
  dueSoonDays: z.number().int(),
  aging: z.record(z.enum(AGING_BUCKETS), MoneyDtoSchema),
  vendors: z.array(
    z.object({
      vendorId: UuidSchema,
      vendorName: z.string(),
      billCount: z.number().int(),
      outstanding: MoneyDtoSchema,
      overdue: MoneyDtoSchema,
    }),
  ),
});
export type PayablesSummaryDto = z.infer<typeof PayablesSummaryDtoSchema>;

export const DueReminderDtoSchema = z.object({
  billId: UuidSchema,
  billNumber: z.string(),
  vendorId: UuidSchema,
  stage: z.enum(['due_soon', 'overdue']),
  dueAt: IsoDateTimeSchema,
  outstanding: MoneyDtoSchema,
});
export type DueReminderDto = z.infer<typeof DueReminderDtoSchema>;
