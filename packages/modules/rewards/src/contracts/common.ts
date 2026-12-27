import { z } from 'zod';

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const IsoDateSchema = z.iso.date();

/** Money crosses boundaries as minor units in an integer string plus an ISO code (ADR-0007). */
export const MoneyDtoSchema = z.object({
  amount: z.string().regex(/^-?\d+$/, 'minor units as an integer string'),
  currency: z.string().length(3),
});
export type MoneyDto = z.infer<typeof MoneyDtoSchema>;

/** A positive amount entered by a person or a client (minor units). */
export const PositiveMoneyInputSchema = z.object({
  amount: z.string().regex(/^[1-9]\d{0,13}$/, 'positive minor units'),
  currency: z.string().length(3).default('INR'),
});

export const PageInputSchema = z.object({
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().min(1).max(500).optional(),
});

export function pageOf<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}

/** A translatable explanation: `key` + `params` for the UI catalogs, `text` as the English fallback. */
export const DescriptionSchema = z.object({
  key: z.string(),
  params: z.record(z.string(), z.unknown()),
  text: z.string(),
});
export type DescriptionDto = z.infer<typeof DescriptionSchema>;

/** Device and network hints sent by apps; used for velocity limits and risk, never trusted alone. */
export const ClientHintsSchema = z.object({
  deviceId: z.string().trim().min(1).max(200).optional(),
  ip: z.string().trim().min(2).max(64).optional(),
});
