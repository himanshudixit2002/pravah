import { z } from 'zod';
import { PURCHASING_LIMITS } from '../domain/types';

/** Money crosses process boundaries as minor units in a string plus an ISO 4217 code. */
export const MoneyDtoSchema = z.object({
  amount: z.string().regex(/^-?\d+$/, 'minor units as an integer string'),
  currency: z.string().length(3),
});
export type MoneyDto = z.infer<typeof MoneyDtoSchema>;

/** Non-negative money for inputs (unit costs, payments), within the JSON-safe range. */
export const MoneyInputSchema = z.object({
  amount: z
    .string()
    .regex(/^\d{1,16}$/, 'minor units as a non-negative integer string')
    .refine((v) => BigInt(v) <= PURCHASING_LIMITS.maxAmountMinor, 'amount is too large'),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .default('INR'),
});
export type MoneyInput = z.input<typeof MoneyInputSchema>;

export const QuantityDtoSchema = z.object({
  scaled: z.string().regex(/^-?\d+$/),
  unit: z.string(),
});

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const IsoDateSchema = z.iso.date();

/**
 * Quantities travel as decimal strings in the product's unit ("2.5" kg): at most three decimals,
 * exactly what the scaled integers hold.
 */
export const QuantityStringSchema = z
  .string()
  .trim()
  .regex(/^\d{1,13}(?:\.\d{1,3})?$/, 'a decimal number with at most three decimals');

/** GST rates in basis points: 18% is 1800. */
export const RateBasisPointsSchema = z
  .number()
  .int()
  .min(0)
  .max(PURCHASING_LIMITS.maxRateBasisPoints);
export const StateCodeSchema = z.string().regex(/^[0-9]{2}$/, 'a two-digit GST state code');
export const NotesSchema = z.string().trim().max(PURCHASING_LIMITS.maxNotesLength);
export const TextSchema = z.string().trim().min(1).max(PURCHASING_LIMITS.maxTextLength);
export const ReferenceSchema = z.string().trim().max(PURCHASING_LIMITS.maxReferenceLength);
export const ExpectedVersionSchema = z.number().int().positive();
export const IdempotencyKeySchema = z.string().trim().min(8).max(200);
export const LimitSchema = z.number().int().min(1).max(100);
export const CursorSchema = z.string().min(1).max(500);

export const pageInputShape = {
  limit: LimitSchema.optional(),
  cursor: CursorSchema.nullable().optional(),
};

/** One page of a keyset-paginated list. */
export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}

export function lines<T extends z.ZodType>(line: T) {
  return z.array(line).min(1).max(PURCHASING_LIMITS.maxLines);
}

export const TaxBreakupDtoSchema = z.object({
  taxType: z.enum(['CGST', 'SGST', 'IGST', 'CESS', 'VAT', 'NONE']),
  rateBasisPoints: z.string().regex(/^\d+$/),
  taxableAmount: MoneyDtoSchema,
  taxAmount: MoneyDtoSchema,
});

export const TotalsDtoSchema = z.object({
  subtotal: MoneyDtoSchema,
  taxTotal: MoneyDtoSchema,
  total: MoneyDtoSchema,
  amountPayable: MoneyDtoSchema,
});
