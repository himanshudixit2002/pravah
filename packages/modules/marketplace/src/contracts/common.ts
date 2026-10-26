import { z } from 'zod';
import { MARKETPLACE_LIMITS } from '../domain/types';

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const VersionSchema = z.number().int().nonnegative();

/** Organization slugs (`org_create_organization` accepts the same shape). */
export const BusinessSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/);

/** Product slugs (catalog's `products.slug` check). */
export const ProductSlugSchema = z
  .string()
  .trim()
  .max(120)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const CategoryKeySchema = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9_]{0,59}$/);

/** Money crosses process boundaries as minor units in a string plus an ISO 4217 code. */
export const MoneyDtoSchema = z.object({
  amount: z.string().regex(/^-?\d+$/, 'minor units as an integer string'),
  currency: z.string().length(3),
});
export type MoneyDto = z.infer<typeof MoneyDtoSchema>;

export const GeoPointSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
export type GeoPointDto = z.infer<typeof GeoPointSchema>;

export const PageInputSchema = z.object({
  limit: z.number().int().min(1).max(MARKETPLACE_LIMITS.pageSizeMax).optional(),
  cursor: z.string().min(1).max(1000).optional(),
});

/** Keyset page of any item schema. */
export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}

export const RatingSummarySchema = z.object({
  average: z.number().min(0).max(5),
  count: z.number().int().nonnegative(),
});
export type RatingSummaryDto = z.infer<typeof RatingSummarySchema>;

/** Use cases without parameters still take an input so every `execute` has the same shape. */
export const EmptyInputSchema = z.object({}).strict();
export type EmptyInput = z.infer<typeof EmptyInputSchema>;
