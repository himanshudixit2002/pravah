import { Currency } from '@pravah/kernel';
import { z } from 'zod';
import { WEEKDAYS } from '../domain/local-time';
import {
  ACTOR_KINDS,
  FULFILMENT_CHOICES,
  FULFILMENT_METHODS,
  HISTORY_KINDS,
  NOTE_VISIBILITIES,
  ORDER_LIMITS,
  ORDER_STATUSES,
  PAYMENT_MODES,
  PAYMENT_STATUSES,
  PROOF_TYPES,
  RETURN_STATUSES,
} from '../domain/types';

/** Money crosses boundaries as minor units in a string plus the ISO code (CONVENTIONS §5). */
export const MoneyDtoSchema = z.object({
  amount: z.string().regex(/^-?\d+$/, 'minor units as an integer string'),
  currency: z.string().length(3),
});
export type MoneyDto = z.infer<typeof MoneyDtoSchema>;

/** A non-negative amount a customer or business may submit, in a currency the kernel knows. */
export const AmountInputSchema = z.object({
  amount: z.string().regex(/^\d{1,16}$/, 'non-negative minor units'),
  currency: z
    .string()
    .length(3)
    .refine((code) => Currency.isKnown(code), 'unknown currency'),
});

/** A quantity as typed: up to 9 whole digits and 3 decimals ("2", "1.5", "0.250"). */
export const QuantityInputSchema = z
  .string()
  .regex(/^\d{1,9}(\.\d{1,3})?$/, 'a quantity with at most three decimals');

export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const IsoDateSchema = z.iso.date();
export const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM');
export const IdempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(ORDER_LIMITS.maxIdempotencyKeyLength);
export const NoteSchema = z.string().trim().min(1).max(ORDER_LIMITS.maxNoteLength);
export const ReasonSchema = z.string().trim().min(1).max(ORDER_LIMITS.maxReasonLength);
export const ExpectedVersionSchema = z.number().int().positive();

export const OrderStatusSchema = z.enum(ORDER_STATUSES);
export const PaymentModeSchema = z.enum(PAYMENT_MODES);
export const PaymentStatusSchema = z.enum(PAYMENT_STATUSES);
export const FulfilmentMethodSchema = z.enum(FULFILMENT_METHODS);
export const FulfilmentChoiceSchema = z.enum(FULFILMENT_CHOICES);
export const ProofTypeSchema = z.enum(PROOF_TYPES);
export const ReturnStatusSchema = z.enum(RETURN_STATUSES);
export const ActorKindSchema = z.enum(ACTOR_KINDS);
export const HistoryKindSchema = z.enum(HISTORY_KINDS);
export const NoteVisibilitySchema = z.enum(NOTE_VISIBILITIES);
export const WeekdaySchema = z.enum(WEEKDAYS);

export const DeliverySlotSchema = z.object({
  date: IsoDateSchema,
  start: TimeSchema,
  end: TimeSchema,
});
export type DeliverySlotDto = z.infer<typeof DeliverySlotSchema>;

export const AddressInputSchema = z.object({
  name: z.string().trim().min(1).max(ORDER_LIMITS.maxNameLength),
  phone: z.string().trim().min(6).max(20),
  line1: z.string().trim().min(1).max(ORDER_LIMITS.maxAddressLineLength),
  line2: z.string().trim().max(ORDER_LIMITS.maxAddressLineLength).nullable().default(null),
  landmark: z.string().trim().max(ORDER_LIMITS.maxLandmarkLength).nullable().default(null),
  city: z.string().trim().min(1).max(ORDER_LIMITS.maxCityLength),
  stateCode: z
    .string()
    .regex(/^[0-9]{2}$/)
    .nullable()
    .default(null),
  pincode: z.string().trim().min(6).max(7),
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
});
export type AddressInput = z.input<typeof AddressInputSchema>;

export const AddressDtoSchema = z.object({
  name: z.string(),
  phone: z.string(),
  line1: z.string(),
  line2: z.string().nullable(),
  landmark: z.string().nullable(),
  city: z.string(),
  stateCode: z.string().nullable(),
  pincode: z.string(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
});
export type AddressDto = z.infer<typeof AddressDtoSchema>;

/** Keyset paging: `limit` 1-100 (default 25) and the opaque cursor of the previous page. */
export const PageInputSchema = z.object({
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().min(1).max(500).nullable().optional(),
});
