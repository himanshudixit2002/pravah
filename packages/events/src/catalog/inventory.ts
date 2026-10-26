import { z } from 'zod';
import { defineEvent } from '../envelope';
import { MoneySchema, QuantitySchema, UuidSchema } from '../schemas';

export const StockLow = defineEvent(
  'StockLow',
  1,
  z.object({
    organizationId: UuidSchema,
    locationId: UuidSchema,
    productId: UuidSchema,
    variantId: UuidSchema.nullable(),
    quantityOnHand: QuantitySchema,
    reorderLevel: QuantitySchema,
  }),
);

export const StockAdjusted = defineEvent(
  'StockAdjusted',
  1,
  z.object({
    organizationId: UuidSchema,
    locationId: UuidSchema,
    productId: UuidSchema,
    variantId: UuidSchema.nullable(),
    movementId: UuidSchema,
    delta: QuantitySchema,
    reason: z.string(),
  }),
);

/** Stock left the business against a sale; carries cost so accounting can post COGS. */
export const InventoryIssued = defineEvent(
  'InventoryIssued',
  1,
  z.object({
    organizationId: UuidSchema,
    sourceType: z.enum(['invoice', 'order', 'prize']),
    sourceId: UuidSchema,
    lines: z.array(
      z.object({
        productId: UuidSchema,
        variantId: UuidSchema.nullable(),
        quantity: QuantitySchema,
        unitCost: MoneySchema,
        totalCost: MoneySchema,
      }),
    ),
    totalCost: MoneySchema,
  }),
);

/**
 * Stock came back against an earlier issue (credit note, voided invoice, order return) at the cost
 * it left with, so a consumer can reverse cost of goods sold for the returned part. A voided
 * invoice also produces `InvoiceVoided`, whose handlers already reverse the whole issue: consumers
 * distinguish the two through `sourceType`.
 */
export const InventoryReturned = defineEvent(
  'InventoryReturned',
  1,
  z.object({
    organizationId: UuidSchema,
    sourceType: z.enum(['credit_note', 'invoice_void', 'order_return']),
    sourceId: UuidSchema,
    originalSourceType: z.enum(['invoice', 'order', 'prize']),
    originalSourceId: UuidSchema,
    lines: z.array(
      z.object({
        productId: UuidSchema,
        variantId: UuidSchema,
        locationId: UuidSchema,
        quantity: QuantitySchema,
        unitCost: MoneySchema,
        totalCost: MoneySchema,
      }),
    ),
    totalCost: MoneySchema,
  }),
);

export const inventoryEvents = {
  StockLow,
  StockAdjusted,
  InventoryIssued,
  InventoryReturned,
} as const;
