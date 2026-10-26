import { z } from 'zod';
import { MARKETPLACE_LIMITS } from '../domain/types';
import { PublicAnnouncementDtoSchema } from './announcements';
import { LiveOfferDtoSchema, PublicProductDtoSchema, WinnerDtoSchema } from './catalog';
import { IsoDateTimeSchema, MoneyDtoSchema, UuidSchema, pageSchema } from './common';
import { BusinessCardDtoSchema, BusinessDetailDtoSchema, CategoryDtoSchema } from './directory';
import {
  DeliveryOptionsSchema,
  HeroSchema,
  HolidaySchema,
  SeoSettingsSchema,
  ServiceAreaSchema,
} from './storefront';

export const RatingHistogramDtoSchema = z.object({
  '1': z.number().int().nonnegative(),
  '2': z.number().int().nonnegative(),
  '3': z.number().int().nonnegative(),
  '4': z.number().int().nonnegative(),
  '5': z.number().int().nonnegative(),
});

/** Everything the public storefront page renders, in one read. */
export const PublicStorefrontDtoSchema = z.object({
  business: BusinessDetailDtoSchema,
  hero: HeroSchema,
  story: z.string().nullable(),
  galleryFileIds: z.array(UuidSchema),
  holidays: z.array(HolidaySchema),
  serviceAreas: z.array(ServiceAreaSchema),
  delivery: DeliveryOptionsSchema,
  seo: SeoSettingsSchema,
  ratingHistogram: RatingHistogramDtoSchema,
  products: z.array(PublicProductDtoSchema),
  offers: z.array(LiveOfferDtoSchema),
  announcements: z.array(PublicAnnouncementDtoSchema),
  /** `null` for anonymous visitors. */
  following: z.boolean().nullable(),
});
export type PublicStorefrontDto = z.infer<typeof PublicStorefrontDtoSchema>;

export const ProductPageDtoSchema = z.object({
  business: BusinessCardDtoSchema,
  product: PublicProductDtoSchema,
});
export type ProductPageDto = z.infer<typeof ProductPageDtoSchema>;

export const OfferPageDtoSchema = z.object({
  business: BusinessCardDtoSchema,
  offer: LiveOfferDtoSchema,
});
export type OfferPageDto = z.infer<typeof OfferPageDtoSchema>;

export const CategoryPageDtoSchema = z.object({
  category: CategoryDtoSchema,
  trail: z.array(CategoryDtoSchema),
  children: z.array(CategoryDtoSchema),
  businesses: pageSchema(BusinessCardDtoSchema),
  products: z.array(PublicProductDtoSchema),
});
export type CategoryPageDto = z.infer<typeof CategoryPageDtoSchema>;

export const HomeFeedInputSchema = z.object({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  city: z.string().trim().min(1).max(MARKETPLACE_LIMITS.cityNameMax).optional(),
  limit: z.number().int().min(1).max(24).optional(),
});
export type HomeFeedInput = z.input<typeof HomeFeedInputSchema>;

export const ExpiringVoucherDtoSchema = z.object({
  voucherId: z.string(),
  organizationId: UuidSchema,
  businessName: z.string(),
  title: z.string(),
  value: MoneyDtoSchema.nullable(),
  expiresAt: IsoDateTimeSchema,
});

export const UpcomingDrawDtoSchema = z.object({
  drawId: z.string(),
  organizationId: UuidSchema,
  businessName: z.string(),
  name: z.string(),
  scheduledAt: IsoDateTimeSchema,
  entries: z.number().int().nonnegative(),
});

/** The home page sections (SPEC: Marketplace → Home page). */
export const HomeFeedDtoSchema = z.object({
  categories: z.array(CategoryDtoSchema),
  featured: z.array(BusinessCardDtoSchema),
  newlyJoined: z.array(BusinessCardDtoSchema),
  liveCampaigns: z.array(LiveOfferDtoSchema),
  trendingOffers: z.array(LiveOfferDtoSchema),
  recentWinners: z.array(WinnerDtoSchema),
  /** Businesses near the visitor, or in their city; empty without either. */
  nearby: z.array(BusinessCardDtoSchema),
  personal: z
    .object({
      following: z.array(BusinessCardDtoSchema),
      expiringVouchers: z.array(ExpiringVoucherDtoSchema),
      upcomingDraws: z.array(UpcomingDrawDtoSchema),
    })
    .nullable(),
});
export type HomeFeedDto = z.infer<typeof HomeFeedDtoSchema>;

export const ListWinnersInputSchema = z.object({
  slug: z.string().trim().min(1).max(60).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});
export type ListWinnersInput = z.input<typeof ListWinnersInputSchema>;

export const ListOffersInputSchema = z.object({
  slug: z.string().trim().min(1).max(60).optional(),
  trending: z.boolean().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});
export type ListOffersInput = z.input<typeof ListOffersInputSchema>;

export const BusinessProductsInputSchema = z.object({
  slug: z.string().trim().min(1).max(60),
  limit: z.number().int().min(1).max(MARKETPLACE_LIMITS.pageSizeMax).optional(),
  cursor: z.string().min(1).max(1000).optional(),
});
export type BusinessProductsInput = z.input<typeof BusinessProductsInputSchema>;
