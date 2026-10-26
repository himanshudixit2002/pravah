import { z } from 'zod';
import { CLOSE_TIME_PATTERN, OPEN_TIME_PATTERN } from '../domain/opening-hours';
import {
  MARKETPLACE_LIMITS,
  ORDERING_MODES,
  SERVICE_AREA_KINDS,
  SOCIAL_PLATFORMS,
  THEME_PRESETS,
  WEEKDAYS,
} from '../domain/types';
import { ISO_DATE_PATTERN } from '../domain/validation';
import { IsoDateTimeSchema, MoneyDtoSchema, UuidSchema, VersionSchema } from './common';

export const ThemePresetSchema = z.enum(THEME_PRESETS);
export const OrderingModeSchema = z.enum(ORDERING_MODES);

export const TimeRangeSchema = z.object({
  open: z.string().regex(OPEN_TIME_PATTERN),
  close: z.string().regex(CLOSE_TIME_PATTERN),
});

export const WeeklyHoursSchema = z.partialRecord(
  z.enum(WEEKDAYS),
  z.array(TimeRangeSchema).max(MARKETPLACE_LIMITS.rangesPerDayMax),
);

export const HolidaySchema = z.object({
  date: z.string().regex(ISO_DATE_PATTERN),
  label: z.string().max(MARKETPLACE_LIMITS.holidayLabelMax).nullable().default(null),
});

export const HeroSchema = z.object({
  title: z.string().max(MARKETPLACE_LIMITS.heroTitleMax).nullable().default(null),
  subtitle: z.string().max(MARKETPLACE_LIMITS.heroSubtitleMax).nullable().default(null),
  imageFileId: UuidSchema.nullable().default(null),
  ctaLabel: z.string().max(MARKETPLACE_LIMITS.ctaLabelMax).nullable().default(null),
});

export const ContactSettingsSchema = z.object({
  phone: z.string().max(20).nullable().default(null),
  whatsapp: z.string().max(20).nullable().default(null),
  email: z.string().max(254).nullable().default(null),
  website: z.string().max(MARKETPLACE_LIMITS.urlMax).nullable().default(null),
  showCall: z.boolean().default(true),
  showWhatsapp: z.boolean().default(true),
  showDirections: z.boolean().default(true),
});

export const SocialLinksSchema = z.partialRecord(
  z.enum(SOCIAL_PLATFORMS),
  z.string().max(MARKETPLACE_LIMITS.urlMax),
);

export const ServiceAreaSchema = z.object({
  kind: z.enum(SERVICE_AREA_KINDS),
  value: z.string().min(1).max(MARKETPLACE_LIMITS.cityNameMax),
});

export const DeliveryOptionsSchema = z.object({
  pickup: z.boolean(),
  homeDelivery: z.boolean(),
  deliveryFee: MoneyDtoSchema,
  minimumOrder: MoneyDtoSchema,
  freeDeliveryAbove: MoneyDtoSchema.nullable().default(null),
  estimatedMinutes: z
    .number()
    .int()
    .min(1)
    .max(MARKETPLACE_LIMITS.estimatedMinutesMax)
    .nullable()
    .default(null),
});

export const SeoSettingsSchema = z.object({
  title: z.string().max(MARKETPLACE_LIMITS.seoTitleMax).nullable().default(null),
  description: z.string().max(MARKETPLACE_LIMITS.seoDescriptionMax).nullable().default(null),
  keywords: z
    .array(z.string().max(MARKETPLACE_LIMITS.seoKeywordMax))
    .max(MARKETPLACE_LIMITS.seoKeywordsMax)
    .default([]),
  ogImageFileId: UuidSchema.nullable().default(null),
});

const settingsShape = {
  themePreset: ThemePresetSchema,
  hero: HeroSchema,
  story: z.string().max(MARKETPLACE_LIMITS.storyMax).nullable(),
  galleryFileIds: z.array(UuidSchema).max(MARKETPLACE_LIMITS.galleryMax),
  social: SocialLinksSchema,
  contact: ContactSettingsSchema,
  hours: WeeklyHoursSchema,
  holidays: z.array(HolidaySchema).max(MARKETPLACE_LIMITS.holidaysMax),
  serviceAreas: z.array(ServiceAreaSchema).max(MARKETPLACE_LIMITS.serviceAreasMax),
  delivery: DeliveryOptionsSchema,
  orderingMode: OrderingModeSchema,
  isPublished: z.boolean(),
  seo: SeoSettingsSchema,
};

/** Send only what changed; `expectedVersion` is 0 before the first save. */
export const UpdateStorefrontInputSchema = z
  .object(settingsShape)
  .partial()
  .extend({ expectedVersion: VersionSchema });
export type UpdateStorefrontInput = z.input<typeof UpdateStorefrontInputSchema>;

export const StorefrontSettingsDtoSchema = z.object(settingsShape);
export type StorefrontSettingsDto = z.infer<typeof StorefrontSettingsDtoSchema>;

/** The editor's view: every setting plus what the plan allows. */
export const StorefrontDtoSchema = StorefrontSettingsDtoSchema.extend({
  organizationId: UuidSchema,
  version: VersionSchema,
  updatedAt: IsoDateTimeSchema.nullable(),
  plan: z.object({ customThemeAllowed: z.boolean(), priorityPlacement: z.boolean() }),
});
export type StorefrontDto = z.infer<typeof StorefrontDtoSchema>;

export const SlugInputSchema = z.object({ slug: z.string().trim().min(1).max(60) });
export type SlugInput = z.input<typeof SlugInputSchema>;

export const ProductPageInputSchema = z.object({
  slug: z.string().trim().min(1).max(60),
  productSlug: z.string().trim().min(1).max(120),
});
export type ProductPageInput = z.input<typeof ProductPageInputSchema>;

export const OfferPageInputSchema = z.object({
  slug: z.string().trim().min(1).max(60),
  campaignId: UuidSchema,
});
export type OfferPageInput = z.input<typeof OfferPageInputSchema>;
