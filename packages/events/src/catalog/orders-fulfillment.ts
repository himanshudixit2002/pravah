import { z } from 'zod';
import { defineEvent } from '../envelope';
import { IsoDateTimeSchema, MoneySchema, QuantitySchema, UuidSchema } from '../schemas';

export const OrderStatusSchema = z.enum([
  'placed',
  'confirmed',
  'packed',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'returned',
]);

export const OrderPlaced = defineEvent(
  'OrderPlaced',
  1,
  z.object({
    organizationId: UuidSchema,
    orderId: UuidSchema,
    orderNumber: z.string(),
    customerId: UuidSchema,
    branchId: UuidSchema.nullable(),
    fulfilmentMethod: z.enum(['pickup', 'own_delivery', 'courier']),
    paymentMode: z.enum(['enquiry', 'pay_at_store', 'pay_on_delivery', 'pay_online']),
    total: MoneySchema,
    lines: z.array(
      z.object({
        productId: UuidSchema,
        variantId: UuidSchema.nullable(),
        quantity: QuantitySchema,
        unitPrice: MoneySchema,
      }),
    ),
    placedAt: IsoDateTimeSchema,
  }),
);

export const OrderStatusChanged = defineEvent(
  'OrderStatusChanged',
  1,
  z.object({
    organizationId: UuidSchema,
    orderId: UuidSchema,
    customerId: UuidSchema,
    fromStatus: OrderStatusSchema.nullable(),
    toStatus: OrderStatusSchema,
    at: IsoDateTimeSchema,
    note: z.string().nullable(),
    trackingNumber: z.string().nullable(),
    trackingUrl: z.string().nullable(),
    invoiceId: UuidSchema.nullable(),
  }),
);

export const DeliveryProofCaptured = defineEvent(
  'DeliveryProofCaptured',
  1,
  z.object({
    organizationId: UuidSchema,
    orderId: UuidSchema,
    method: z.enum(['photo', 'otp']),
    fileId: UuidSchema.nullable(),
    at: IsoDateTimeSchema,
  }),
);

/** A customer asked to return (part of) a delivered order; the business reviews it. */
export const OrderReturnRequested = defineEvent(
  'OrderReturnRequested',
  1,
  z.object({
    organizationId: UuidSchema,
    orderId: UuidSchema,
    returnId: UuidSchema,
    customerId: UuidSchema,
    reason: z.string(),
    refundAmount: MoneySchema,
    requestedAt: IsoDateTimeSchema,
  }),
);

/** The business approved or rejected a return request (completion is `OrderStatusChanged`). */
export const OrderReturnDecided = defineEvent(
  'OrderReturnDecided',
  1,
  z.object({
    organizationId: UuidSchema,
    orderId: UuidSchema,
    returnId: UuidSchema,
    customerId: UuidSchema,
    decision: z.enum(['approved', 'rejected']),
    note: z.string().nullable(),
    decidedAt: IsoDateTimeSchema,
  }),
);

export const orderEvents = {
  OrderPlaced,
  OrderStatusChanged,
  DeliveryProofCaptured,
  OrderReturnRequested,
  OrderReturnDecided,
} as const;
