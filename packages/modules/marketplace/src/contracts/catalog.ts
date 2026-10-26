import { z } from 'zod';
import { IsoDateTimeSchema, MoneyDtoSchema, RatingSummarySchema, UuidSchema } from './common';

export const PublicVariantDtoSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  options: z.record(z.string(), z.string()),
  price: MoneyDtoSchema,
  mrp: MoneyDtoSchema.nullable(),
  isDefault: z.boolean(),
});

/** A published product as anyone may see it (no costs, SKUs, stock or tax internals). */
export const PublicProductDtoSchema = z.object({
  productId: UuidSchema,
  organizationId: UuidSchema,
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  productType: z.enum(['product', 'service']),
  unit: z.string(),
  price: MoneyDtoSchema,
  mrp: MoneyDtoSchema.nullable(),
  primaryImageFileId: UuidSchema.nullable(),
  imageFileIds: z.array(UuidSchema),
  categoryKey: z.string().nullable(),
  isFeatured: z.boolean(),
  collectionIds: z.array(UuidSchema),
  tags: z.array(z.string()),
  variants: z.array(PublicVariantDtoSchema),
  rating: RatingSummarySchema,
  publishedAt: IsoDateTimeSchema,
  path: z.string(),
});
export type PublicProductDto = z.infer<typeof PublicProductDtoSchema>;

export const LiveOfferDtoSchema = z.object({
  campaignId: UuidSchema,
  organizationId: UuidSchema,
  businessSlug: z.string().nullable(),
  businessName: z.string().nullable(),
  title: z.string(),
  summary: z.string().nullable(),
  type: z.string(),
  startsAt: IsoDateTimeSchema,
  endsAt: IsoDateTimeSchema.nullable(),
  isLive: z.boolean(),
  path: z.string().nullable(),
});
export type LiveOfferDto = z.infer<typeof LiveOfferDtoSchema>;

export const WinnerDtoSchema = z.object({
  winnerId: UuidSchema,
  organizationId: UuidSchema,
  businessSlug: z.string().nullable(),
  businessName: z.string().nullable(),
  drawId: UuidSchema,
  maskedName: z.string(),
  prizeName: z.string(),
  announcedAt: IsoDateTimeSchema,
});
export type WinnerDto = z.infer<typeof WinnerDtoSchema>;
