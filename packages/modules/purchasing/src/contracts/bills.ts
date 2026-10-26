import { z } from 'zod';
import { BILL_LINE_KINDS, SUPPLY_TYPES, VENDOR_BILL_STATUSES } from '../domain/types';
import {
  ExpectedVersionSchema,
  IdempotencyKeySchema,
  IsoDateTimeSchema,
  MoneyDtoSchema,
  MoneyInputSchema,
  NotesSchema,
  QuantityDtoSchema,
  QuantityStringSchema,
  RateBasisPointsSchema,
  ReferenceSchema,
  StateCodeSchema,
  TaxBreakupDtoSchema,
  TextSchema,
  TotalsDtoSchema,
  UuidSchema,
  lines,
  pageInputShape,
  pageSchema,
} from './common';

const taxFields = {
  taxRateBasisPoints: RateBasisPointsSchema.optional(),
  cessBasisPoints: RateBasisPointsSchema.optional(),
  supplyType: z.enum(SUPPLY_TYPES).optional(),
  hsnSac: z
    .string()
    .regex(/^[0-9]{4,8}$/)
    .nullable()
    .optional(),
};

/** Either a value (`amount`) or a quantity at a unit cost. */
const pricedFields = {
  amount: MoneyInputSchema.optional(),
  quantity: QuantityStringSchema.optional(),
  unitCost: MoneyInputSchema.optional(),
};

const priced = (l: { amount?: unknown; quantity?: unknown; unitCost?: unknown }) =>
  l.amount !== undefined
    ? l.quantity === undefined && l.unitCost === undefined
    : l.quantity !== undefined && l.unitCost !== undefined;

/** Stock billed against a goods receipt line; quantity and cost default to the unbilled receipt. */
export const InventoryBillLineInputSchema = z.object({
  kind: z.literal('inventory'),
  goodsReceiptLineId: UuidSchema,
  quantity: QuantityStringSchema.optional(),
  unitCost: MoneyInputSchema.optional(),
  ...taxFields,
});

export const ExpenseBillLineInputSchema = z
  .object({
    kind: z.literal('expense'),
    expenseCategoryKey: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
    description: TextSchema,
    /** A service from the catalog fills HSN/SAC and the GST rate when they are not given. */
    variantId: UuidSchema.optional(),
    ...pricedFields,
    ...taxFields,
  })
  .refine(priced, 'give an amount, or a quantity with a unit cost');

export const AssetBillLineInputSchema = z
  .object({
    kind: z.literal('asset'),
    description: TextSchema,
    ...pricedFields,
    ...taxFields,
  })
  .refine(priced, 'give an amount, or a quantity with a unit cost');

export const BillLineInputSchema = z.discriminatedUnion('kind', [
  InventoryBillLineInputSchema,
  ExpenseBillLineInputSchema,
  AssetBillLineInputSchema,
]);
export type BillLineInput = z.input<typeof BillLineInputSchema>;

export const RecordVendorBillInputSchema = z
  .object({
    /** A stored draft to update (and record unless `saveAsDraft`). */
    billId: UuidSchema.optional(),
    expectedVersion: ExpectedVersionSchema.optional(),
    vendorId: UuidSchema,
    vendorInvoiceNumber: ReferenceSchema.nullable().optional(),
    purchaseOrderId: UuidSchema.nullable().optional(),
    billDate: IsoDateTimeSchema,
    /** Defaults to the bill date plus the vendor's payment terms. */
    dueAt: IsoDateTimeSchema.nullable().optional(),
    reverseCharge: z.boolean().optional(),
    /** Defaults to the business's GST state. */
    placeOfSupplyStateCode: StateCodeSchema.optional(),
    lines: lines(BillLineInputSchema),
    notes: NotesSchema.nullable().optional(),
    attachmentFileId: UuidSchema.nullable().optional(),
    saveAsDraft: z.boolean().optional(),
    idempotencyKey: IdempotencyKeySchema.optional(),
  })
  .refine((b) => (b.billId === undefined) === (b.expectedVersion === undefined), {
    message: 'a draft is updated with its expected version',
    path: ['expectedVersion'],
  });
export type RecordVendorBillInput = z.input<typeof RecordVendorBillInputSchema>;

export const VoidVendorBillInputSchema = z.object({
  billId: UuidSchema,
  expectedVersion: ExpectedVersionSchema,
  reason: TextSchema,
});
export type VoidVendorBillInput = z.input<typeof VoidVendorBillInputSchema>;

export const GetBillInputSchema = z.object({ billId: UuidSchema });
export type GetBillInput = z.input<typeof GetBillInputSchema>;

export const ListBillsInputSchema = z.object({
  statuses: z.array(z.enum(VENDOR_BILL_STATUSES)).max(5).nullable().optional(),
  vendorId: UuidSchema.nullable().optional(),
  due: z.enum(['overdue', 'due_soon']).nullable().optional(),
  dueSoonDays: z.number().int().min(1).max(90).optional(),
  ...pageInputShape,
});
export type ListBillsInput = z.input<typeof ListBillsInputSchema>;

export const VendorBillLineDtoSchema = z.object({
  id: UuidSchema,
  lineNo: z.number().int(),
  kind: z.enum(BILL_LINE_KINDS),
  goodsReceiptLineId: UuidSchema.nullable(),
  productId: UuidSchema.nullable(),
  variantId: UuidSchema.nullable(),
  expenseCategoryKey: z.string().nullable(),
  description: z.string(),
  hsnSac: z.string().nullable(),
  quantity: QuantityDtoSchema.nullable(),
  unitCost: MoneyDtoSchema.nullable(),
  taxRateBasisPoints: z.number().int(),
  cessBasisPoints: z.number().int(),
  supplyType: z.enum(SUPPLY_TYPES),
  taxableAmount: MoneyDtoSchema,
  taxAmount: MoneyDtoSchema,
  debitedQuantity: QuantityDtoSchema.nullable(),
  debitedTaxable: MoneyDtoSchema,
  debitedTax: MoneyDtoSchema,
});

export const VendorBillDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  number: z.string().nullable(),
  vendorId: UuidSchema,
  vendorInvoiceNumber: z.string().nullable(),
  purchaseOrderId: UuidSchema.nullable(),
  billDate: IsoDateTimeSchema,
  dueAt: IsoDateTimeSchema.nullable(),
  supplierStateCode: z.string().nullable(),
  placeOfSupplyStateCode: z.string().nullable(),
  reverseCharge: z.boolean(),
  currency: z.string(),
  lines: z.array(VendorBillLineDtoSchema),
  taxBreakup: z.array(TaxBreakupDtoSchema),
  totals: TotalsDtoSchema,
  amountPaid: MoneyDtoSchema,
  amountDebited: MoneyDtoSchema,
  outstanding: MoneyDtoSchema,
  status: z.enum(VENDOR_BILL_STATUSES),
  isOverdue: z.boolean(),
  notes: z.string().nullable(),
  attachmentFileId: UuidSchema.nullable(),
  recordedAt: IsoDateTimeSchema.nullable(),
  voidedAt: IsoDateTimeSchema.nullable(),
  voidReason: z.string().nullable(),
  version: z.number().int(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type VendorBillDto = z.infer<typeof VendorBillDtoSchema>;

export const VendorBillPageDtoSchema = pageSchema(VendorBillDtoSchema);
export type VendorBillPageDto = z.infer<typeof VendorBillPageDtoSchema>;
