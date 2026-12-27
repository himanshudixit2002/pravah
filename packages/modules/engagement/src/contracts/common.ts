import { z } from 'zod';

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });

/** Money crosses boundaries as minor units in a string plus an ISO code (ADR-0007). */
export const MoneyJsonSchema = z.object({
  amount: z.string().regex(/^-?\d{1,18}$/, 'minor units as an integer string'),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
export type MoneyJson = z.infer<typeof MoneyJsonSchema>;

/** Non-negative money (prize values, budgets, rates). */
export const NonNegativeMoneySchema = MoneyJsonSchema.refine((m) => !m.amount.startsWith('-'), {
  message: 'cannot be negative',
});

export const PageInputSchema = z.object({
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().min(1).max(500).optional(),
});
export type PageInput = z.input<typeof PageInputSchema>;

export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}

export interface PageDto<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}

export const IdempotencyKeySchema = z.string().min(8).max(200);
