import { MAX_PAGE_SIZE } from '@pravah/kernel';
import { z } from 'zod';
import { REASON_MAX_LENGTH, REASON_MIN_LENGTH } from '../domain/validation';

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const VersionSchema = z.number().int().nonnegative();

/** A human reason for an admin decision (suspend, reject, block): 3-500 characters. */
export const ReasonSchema = z.string().trim().min(REASON_MIN_LENGTH).max(REASON_MAX_LENGTH);
/** An optional note; empty strings are allowed and stored as null. */
export const NoteSchema = z.string().trim().max(REASON_MAX_LENGTH).nullable().optional();

/** Keyset pagination input shared by every list: `cursor` is opaque, from the previous page. */
export const PageInputShape = {
  limit: z.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  cursor: z.string().min(1).max(1000).nullable().optional(),
} as const;

export function pageDtoSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}

/** Money crosses process boundaries as minor units in an integer string plus an ISO code. */
export const MoneyDtoSchema = z.object({
  amount: z.string().regex(/^\d{1,15}$/, 'minor units as a non-negative integer string'),
  currency: z.literal('INR'),
});

/** A JSON object (details, meta): keys are strings, values anything JSON. */
export const JsonObjectSchema = z.record(z.string(), z.unknown());
