import { z } from 'zod';
import { INVENTORY_LIMITS } from '../domain/types';

/** Money crosses process boundaries as minor units in a string plus an ISO 4217 code. */
export const MoneyDtoSchema = z.object({
  amount: z.string().regex(/^-?\d+$/, 'minor units as an integer string'),
  currency: z.string().length(3),
});
export type MoneyDto = z.infer<typeof MoneyDtoSchema>;

/** Non-negative money for inputs (unit costs). */
export const CostInputSchema = z.object({
  amount: z.string().regex(/^\d+$/, 'minor units as a non-negative integer string'),
  currency: z.string().length(3),
});

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const IsoDateSchema = z.iso.date();

/**
 * Quantities travel as decimal strings in the product's unit ("2.5" kg), like the catalog's reorder
 * levels: at most three decimals, exactly what the scaled integers hold.
 */
export const QuantityStringSchema = z
  .string()
  .trim()
  .regex(/^\d+(?:\.\d{1,3})?$/, 'a decimal number with at most three decimals');
export const SignedQuantityStringSchema = z
  .string()
  .trim()
  .regex(/^-?\d+(?:\.\d{1,3})?$/, 'a signed decimal number with at most three decimals');

export const SerialNumbersSchema = z
  .array(z.string().trim().min(1).max(INVENTORY_LIMITS.maxSerialLength))
  .max(INVENTORY_LIMITS.maxSerialsPerLine);

export const ReasonSchema = z.string().trim().min(1).max(INVENTORY_LIMITS.maxReasonLength);
export const NotesSchema = z.string().trim().max(INVENTORY_LIMITS.maxNotesLength);
export const LimitSchema = z.number().int().min(1).max(100);
export const CursorSchema = z.string().min(1).max(500);
export const ExpectedVersionSchema = z.number().int().positive();

/** Exactly one of `variantId` and `productId` (a product means its default variant). */
export const itemRefShape = {
  variantId: UuidSchema.optional(),
  productId: UuidSchema.optional(),
};

export function hasExactlyOneItem(value: {
  variantId?: string | undefined;
  productId?: string | undefined;
}): boolean {
  return (value.variantId === undefined) !== (value.productId === undefined);
}

export const ITEM_MESSAGE = 'give exactly one of variantId and productId';

/** One page of a keyset-paginated list. */
export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}

export interface PageDto<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}
