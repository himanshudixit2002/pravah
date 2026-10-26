import { z } from 'zod';
import {
  IdempotencyKeySchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  MoneyDtoSchema,
  MoneyInputSchema,
  NotesSchema,
  QuantityDtoSchema,
  QuantityStringSchema,
  ReferenceSchema,
  UuidSchema,
  lines,
  pageInputShape,
  pageSchema,
} from './common';

export const ReceiptBatchInputSchema = z.object({
  batchNumber: z.string().trim().min(1).max(64),
  expiryDate: IsoDateSchema.nullable().optional(),
  manufacturedDate: IsoDateSchema.nullable().optional(),
});

/**
 * Against an order line (the variant and cost default from it) or standalone (a variant; the cost
 * defaults to the catalog's cost price).
 */
export const ReceiptLineInputSchema = z
  .object({
    purchaseOrderLineId: UuidSchema.optional(),
    variantId: UuidSchema.optional(),
    quantity: QuantityStringSchema,
    unitCost: MoneyInputSchema.optional(),
    batch: ReceiptBatchInputSchema.optional(),
  })
  .refine(
    (l) => l.purchaseOrderLineId !== undefined || l.variantId !== undefined,
    'give purchaseOrderLineId or variantId',
  );

export const ReceiveGoodsInputSchema = z
  .object({
    purchaseOrderId: UuidSchema.optional(),
    /** Required without an order; must match the order's vendor with one. */
    vendorId: UuidSchema.optional(),
    /** Defaults to the order's location, then the organization's default branch. */
    locationId: UuidSchema.nullable().optional(),
    receivedAt: IsoDateTimeSchema.optional(),
    vendorReference: ReferenceSchema.nullable().optional(),
    notes: NotesSchema.nullable().optional(),
    lines: lines(ReceiptLineInputSchema),
    idempotencyKey: IdempotencyKeySchema.optional(),
  })
  .refine((r) => r.purchaseOrderId !== undefined || r.vendorId !== undefined, {
    message: 'give purchaseOrderId or vendorId',
    path: ['vendorId'],
  });
export type ReceiveGoodsInput = z.input<typeof ReceiveGoodsInputSchema>;

export const GetGoodsReceiptInputSchema = z.object({ receiptId: UuidSchema });
export type GetGoodsReceiptInput = z.input<typeof GetGoodsReceiptInputSchema>;

export const ListGoodsReceiptsInputSchema = z.object({
  vendorId: UuidSchema.nullable().optional(),
  purchaseOrderId: UuidSchema.nullable().optional(),
  ...pageInputShape,
});
export type ListGoodsReceiptsInput = z.input<typeof ListGoodsReceiptsInputSchema>;

export const GoodsReceiptLineDtoSchema = z.object({
  id: UuidSchema,
  lineNo: z.number().int(),
  purchaseOrderLineId: UuidSchema.nullable(),
  productId: UuidSchema,
  variantId: UuidSchema,
  description: z.string(),
  hsnSac: z.string().nullable(),
  quantity: QuantityDtoSchema,
  unitCost: MoneyDtoSchema,
  value: MoneyDtoSchema,
  batch: z
    .object({
      batchNumber: z.string(),
      expiryDate: IsoDateSchema.nullable(),
      manufacturedDate: IsoDateSchema.nullable(),
    })
    .nullable(),
  billedQuantity: QuantityDtoSchema,
  returnedQuantity: QuantityDtoSchema,
});

export const GoodsReceiptDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  number: z.string().nullable(),
  vendorId: UuidSchema,
  purchaseOrderId: UuidSchema.nullable(),
  locationId: UuidSchema,
  receivedAt: IsoDateTimeSchema,
  vendorReference: z.string().nullable(),
  notes: z.string().nullable(),
  currency: z.string(),
  lines: z.array(GoodsReceiptLineDtoSchema),
  totalValue: MoneyDtoSchema,
  createdAt: IsoDateTimeSchema,
});
export type GoodsReceiptDto = z.infer<typeof GoodsReceiptDtoSchema>;

export const GoodsReceiptPageDtoSchema = pageSchema(GoodsReceiptDtoSchema);
export type GoodsReceiptPageDto = z.infer<typeof GoodsReceiptPageDtoSchema>;
