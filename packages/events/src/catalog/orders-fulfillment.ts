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

export const orderEvents = { OrderPlaced, OrderStatusChanged, DeliveryProofCaptured } as const;
