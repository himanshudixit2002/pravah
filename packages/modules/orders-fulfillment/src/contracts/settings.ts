import { z } from 'zod';
import { SLOT_MINUTES } from '../domain/delivery-slot';
import { DELIVERY_METHODS, ORDER_LIMITS } from '../domain/types';
import { TimeSchema } from './common';

export const SlotWindowSchema = z.object({ from: TimeSchema, to: TimeSchema });

const dayWindows = z.array(SlotWindowSchema).max(ORDER_LIMITS.maxSlotWindowsPerDay);

export const SlotSettingsSchema = z.object({
  enabled: z.boolean(),
  required: z.boolean(),
  slotMinutes: z.union(SLOT_MINUTES.map((m) => z.literal(m))),
  leadMinutes: z.number().int().min(0).max(ORDER_LIMITS.maxLeadMinutes),
  daysAhead: z.number().int().min(1).max(ORDER_LIMITS.maxSlotDaysAhead),
  capacity: z.number().int().min(1).max(ORDER_LIMITS.maxSlotCapacity).nullable(),
  weekly: z.object({
    mon: dayWindows,
    tue: dayWindows,
    wed: dayWindows,
    thu: dayWindows,
    fri: dayWindows,
    sat: dayWindows,
    sun: dayWindows,
  }),
});
export type SlotSettingsDto = z.infer<typeof SlotSettingsSchema>;

/** Stored settings: any slot length the database holds reads back (inputs are stricter). */
const StoredSlotSettingsSchema = SlotSettingsSchema.extend({ slotMinutes: z.number().int() });

export const OrderSettingsDtoSchema = z.object({
  organizationId: z.uuid(),
  returnWindowDays: z.number().int(),
  defaultDeliveryMethod: z.enum(DELIVERY_METHODS),
  requireDeliveryProof: z.boolean(),
  deliveryOtp: z.boolean(),
  otpTtlMinutes: z.number().int(),
  deliveryRadiusKm: z.number().int().nullable(),
  autoCancelUnpaidMinutes: z.number().int().nullable(),
  slots: StoredSlotSettingsSchema,
  version: z.number().int(),
});
export type OrderSettingsDto = z.infer<typeof OrderSettingsDtoSchema>;

/** A partial update under optimistic concurrency (version 0 for the first save). */
export const UpdateOrderSettingsInputSchema = z.object({
  expectedVersion: z.number().int().min(0),
  returnWindowDays: z.number().int().min(0).max(ORDER_LIMITS.maxReturnWindowDays).optional(),
  defaultDeliveryMethod: z.enum(DELIVERY_METHODS).optional(),
  requireDeliveryProof: z.boolean().optional(),
  deliveryOtp: z.boolean().optional(),
  otpTtlMinutes: z.number().int().min(5).max(10_080).optional(),
  deliveryRadiusKm: z.number().int().min(1).max(ORDER_LIMITS.maxRadiusKm).nullable().optional(),
  autoCancelUnpaidMinutes: z
    .number()
    .int()
    .min(5)
    .max(ORDER_LIMITS.maxUnpaidMinutes)
    .nullable()
    .optional(),
  slots: SlotSettingsSchema.optional(),
});
export type UpdateOrderSettingsInput = z.input<typeof UpdateOrderSettingsInputSchema>;
