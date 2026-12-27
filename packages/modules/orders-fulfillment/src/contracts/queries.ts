import { z } from 'zod';
import {
  DeliverySlotSchema,
  FulfilmentMethodSchema,
  IsoDateTimeSchema,
  OrderStatusSchema,
  PageInputSchema,
  PaymentStatusSchema,
  ReturnStatusSchema,
} from './common';

export const OrderRefInputSchema = z.object({ orderId: z.uuid() });
export type OrderRefInput = z.input<typeof OrderRefInputSchema>;

/** The business order list: filters, branch (within the caller's branches) and keyset paging. */
export const ListOrdersInputSchema = PageInputSchema.extend({
  statuses: z.array(OrderStatusSchema).min(1).max(8).optional(),
  paymentStatuses: z.array(PaymentStatusSchema).min(1).max(4).optional(),
  method: FulfilmentMethodSchema.optional(),
  branchId: z.uuid().optional(),
  customerId: z.uuid().optional(),
  placedFrom: IsoDateTimeSchema.optional(),
  placedTo: IsoDateTimeSchema.optional(),
  search: z.string().trim().min(1).max(40).optional(),
});
export type ListOrdersInput = z.input<typeof ListOrdersInputSchema>;

/** The customer's purchases hub across every business (optionally one). */
export const ListMyOrdersInputSchema = PageInputSchema.extend({
  organizationId: z.uuid().optional(),
  statuses: z.array(OrderStatusSchema).min(1).max(8).optional(),
});
export type ListMyOrdersInput = z.input<typeof ListMyOrdersInputSchema>;

export const ListReturnsInputSchema = PageInputSchema.extend({
  statuses: z.array(ReturnStatusSchema).min(1).max(4).optional(),
});
export type ListReturnsInput = z.input<typeof ListReturnsInputSchema>;

export const ListDeliverySlotsInputSchema = z.object({ organizationId: z.uuid() });
export type ListDeliverySlotsInput = z.input<typeof ListDeliverySlotsInputSchema>;

export const OfferedSlotDtoSchema = DeliverySlotSchema.extend({
  remaining: z.number().int().nullable(),
});
export const DeliverySlotsDtoSchema = z.object({
  enabled: z.boolean(),
  required: z.boolean(),
  timezone: z.string(),
  slots: z.array(OfferedSlotDtoSchema),
});
export type DeliverySlotsDto = z.infer<typeof DeliverySlotsDtoSchema>;

export const CheckServiceAreaInputSchema = z.object({
  organizationId: z.uuid(),
  pincode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{5}$/),
  city: z.string().trim().min(1).max(100),
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
});
export type CheckServiceAreaInput = z.input<typeof CheckServiceAreaInputSchema>;

export const ServiceAreaDtoSchema = z.object({
  served: z.boolean(),
  matchedBy: z.enum(['unrestricted', 'pincode', 'city', 'radius']).nullable(),
  reason: z.enum(['not_listed', 'too_far', 'location_needed']).nullable(),
});
export type ServiceAreaDto = z.infer<typeof ServiceAreaDtoSchema>;
