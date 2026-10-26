import { z } from 'zod';
import { PURCHASE_ORDER_STATUSES } from '../domain/types';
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
  TaxBreakupDtoSchema,
  TextSchema,
  TotalsDtoSchema,
  UuidSchema,
  lines,
  pageInputShape,
  pageSchema,
} from './common';

/** A catalog variant to order; cost and tax default to the catalog's cost price and GST rate. */
export const PurchaseOrderLineInputSchema = z.object({
  variantId: UuidSchema,
  quantity: QuantityStringSchema,
  unitCost: MoneyInputSchema.optional(),
  taxRateBasisPoints: RateBasisPointsSchema.optional(),
  description: TextSchema.optional(),
});

const orderContent = {
  vendorId: UuidSchema,
  /** Where the goods should arrive; receipts default to it. */
  locationId: UuidSchema.nullable().optional(),
  orderedAt: IsoDateTimeSchema.optional(),
  expectedAt: IsoDateTimeSchema.nullable().optional(),
  notes: NotesSchema.nullable().optional(),
  lines: lines(PurchaseOrderLineInputSchema),
};

export const CreatePurchaseOrderInputSchema = z.object({
  ...orderContent,
  idempotencyKey: IdempotencyKeySchema.optional(),
});
export type CreatePurchaseOrderInput = z.input<typeof CreatePurchaseOrderInputSchema>;

export const UpdatePurchaseOrderInputSchema = z.object({
  purchaseOrderId: UuidSchema,
  expectedVersion: ExpectedVersionSchema,
  ...orderContent,
});
export type UpdatePurchaseOrderInput = z.input<typeof UpdatePurchaseOrderInputSchema>;

export const PurchaseOrderActionInputSchema = z.object({
  purchaseOrderId: UuidSchema,
  expectedVersion: ExpectedVersionSchema,
});
export type PurchaseOrderActionInput = z.input<typeof PurchaseOrderActionInputSchema>;

export const CancelPurchaseOrderInputSchema = PurchaseOrderActionInputSchema.extend({
  reason: NotesSchema.optional(),
});
export type CancelPurchaseOrderInput = z.input<typeof CancelPurchaseOrderInputSchema>;

export const GetPurchaseOrderInputSchema = z.object({ purchaseOrderId: UuidSchema });
export type GetPurchaseOrderInput = z.input<typeof GetPurchaseOrderInputSchema>;

export const ListPurchaseOrdersInputSchema = z.object({
  statuses: z.array(z.enum(PURCHASE_ORDER_STATUSES)).max(6).nullable().optional(),
  vendorId: UuidSchema.nullable().optional(),
  ...pageInputShape,
});
export type ListPurchaseOrdersInput = z.input<typeof ListPurchaseOrdersInputSchema>;

export const PurchaseOrderLineDtoSchema = z.object({
  id: UuidSchema,
  lineNo: z.number().int(),
  productId: UuidSchema,
  variantId: UuidSchema,
  description: z.string(),
  hsnSac: z.string().nullable(),
  quantity: QuantityDtoSchema,
  unitCost: MoneyDtoSchema,
  taxRateBasisPoints: z.number().int(),
  cessBasisPoints: z.number().int(),
  taxableAmount: MoneyDtoSchema,
  taxAmount: MoneyDtoSchema,
  receivedQuantity: QuantityDtoSchema,
  openQuantity: QuantityDtoSchema,
});

export const PurchaseOrderDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  number: z.string().nullable(),
  vendorId: UuidSchema,
  locationId: UuidSchema.nullable(),
  status: z.enum(PURCHASE_ORDER_STATUSES),
  orderedAt: IsoDateTimeSchema,
  expectedAt: IsoDateTimeSchema.nullable(),
  currency: z.string(),
  notes: z.string().nullable(),
  lines: z.array(PurchaseOrderLineDtoSchema),
  taxBreakup: z.array(TaxBreakupDtoSchema),
  totals: TotalsDtoSchema,
  sentAt: IsoDateTimeSchema.nullable(),
  closedAt: IsoDateTimeSchema.nullable(),
  cancelledAt: IsoDateTimeSchema.nullable(),
  cancelReason: z.string().nullable(),
  version: z.number().int(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type PurchaseOrderDto = z.infer<typeof PurchaseOrderDtoSchema>;

export const PurchaseOrderPageDtoSchema = pageSchema(PurchaseOrderDtoSchema);
export type PurchaseOrderPageDto = z.infer<typeof PurchaseOrderPageDtoSchema>;
