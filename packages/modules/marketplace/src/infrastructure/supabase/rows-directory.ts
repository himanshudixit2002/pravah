import { asId, Money } from '@pravah/kernel';
import { z } from 'zod';
import { type DirectoryEntry } from '../../domain/directory-entry';
import { pointOrNull } from '../../domain/geo';
import { type PublicStorefront } from '../../domain/ports';
import { type StorefrontProps, type StorefrontSettings } from '../../domain/storefront';
import { ORDERING_MODES, SERVICE_AREA_KINDS, THEME_PRESETS, type FileId } from '../../domain/types';
import {
  ContactRowSchema,
  HistogramRowSchema,
  MinorSchema,
  NumericSchema,
  SocialRowSchema,
  TimestampSchema,
  WeeklyHoursRowSchema,
} from './rows-common';

/** Public columns of `business_directory` (anon holds a column grant on exactly these). */
export const DIRECTORY_COLUMNS =
  'organization_id, slug, display_name, tagline, categories, primary_category, city, state_code, latitude, longitude, ' +
  'locations, contact, social, is_verified, rating_avg, rating_count, has_live_offers, is_featured, priority_rank, ' +
  'custom_theme_allowed, follower_count, joined_at, logo_file_id, cover_file_id, brand_color, theme_preset, ' +
  'ordering_mode, hours, holidays, timezone, is_listed, refreshed_at';

const LocationRowSchema = z.object({
  branchId: z.string(),
  name: z.string(),
  line1: z.string().nullable(),
  line2: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  postalCode: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  phone: z.string().nullable(),
  isPrimary: z.boolean(),
});

export const DirectoryRowSchema = z.object({
  organization_id: z.uuid(),
  slug: z.string(),
  display_name: z.string(),
  tagline: z.string().nullable(),
  categories: z.array(z.string()),
  primary_category: z.string().nullable(),
  city: z.string().nullable(),
  state_code: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  locations: z.array(LocationRowSchema),
  contact: ContactRowSchema,
  social: SocialRowSchema,
  is_verified: z.boolean(),
  rating_avg: NumericSchema,
  rating_count: z.number().int(),
  has_live_offers: z.boolean(),
  is_featured: z.boolean(),
  priority_rank: z.number().int(),
  custom_theme_allowed: z.boolean(),
  follower_count: z.number().int(),
  joined_at: TimestampSchema,
  logo_file_id: z.uuid().nullable(),
  cover_file_id: z.uuid().nullable(),
  brand_color: z.string().nullable(),
  theme_preset: z.enum(THEME_PRESETS),
  ordering_mode: z.enum(ORDERING_MODES),
  hours: WeeklyHoursRowSchema,
  holidays: z.array(z.string()),
  timezone: z.string(),
  is_listed: z.boolean(),
  refreshed_at: TimestampSchema,
});
export type DirectoryRow = z.output<typeof DirectoryRowSchema>;

export function toDirectoryEntry(row: DirectoryRow): DirectoryEntry {
  return {
    organizationId: asId<'OrganizationId'>(row.organization_id),
    slug: row.slug,
    displayName: row.display_name,
    tagline: row.tagline,
    categories: row.categories,
    primaryCategory: row.primary_category,
    city: row.city,
    stateCode: row.state_code,
    location: pointOrNull(row.latitude, row.longitude),
    locations: row.locations,
    contact: row.contact,
    social: row.social,
    isVerified: row.is_verified,
    ratingAverage: row.rating_avg,
    ratingCount: row.rating_count,
    hasLiveOffers: row.has_live_offers,
    isFeatured: row.is_featured,
    priorityRank: row.priority_rank,
    followerCount: row.follower_count,
    joinedAt: row.joined_at,
    logoFileId: row.logo_file_id === null ? null : asId<'FileId'>(row.logo_file_id),
    coverFileId: row.cover_file_id === null ? null : asId<'FileId'>(row.cover_file_id),
    brandColor: row.brand_color,
    themePreset: row.theme_preset,
    orderingMode: row.ordering_mode,
    hours: row.hours,
    holidays: row.holidays,
    timezone: row.timezone,
    isListed: row.is_listed,
    customThemeAllowed: row.custom_theme_allowed,
    refreshedAt: row.refreshed_at,
  };
}

const HeroRowSchema = z.object({
  title: z.string().nullable().default(null),
  subtitle: z.string().nullable().default(null),
  imageFileId: z.uuid().nullable().default(null),
  ctaLabel: z.string().nullable().default(null),
});

const DeliveryRowSchema = z.object({
  pickup: z.boolean().default(true),
  homeDelivery: z.boolean().default(false),
  currency: z.string().length(3).default('INR'),
  deliveryFeeMinor: MinorSchema.default('0'),
  minimumOrderMinor: MinorSchema.default('0'),
  freeDeliveryAboveMinor: MinorSchema.nullable().default(null),
  estimatedMinutes: z.number().int().nullable().default(null),
});

const SeoRowSchema = z.object({
  title: z.string().nullable().default(null),
  description: z.string().nullable().default(null),
  keywords: z.array(z.string()).default([]),
  ogImageFileId: z.uuid().nullable().default(null),
});

const HolidayRowSchema = z.object({ date: z.string(), label: z.string().nullable().default(null) });
const ServiceAreaRowSchema = z.object({ kind: z.enum(SERVICE_AREA_KINDS), value: z.string() });

export const STOREFRONT_COLUMNS =
  'organization_id, theme_preset, hero, story, gallery_file_ids, social, contact, hours, holidays, service_areas, ' +
  'delivery, ordering_mode, is_published, seo, version, created_at, updated_at';

export const StorefrontRowSchema = z.object({
  organization_id: z.uuid(),
  theme_preset: z.enum(THEME_PRESETS),
  hero: HeroRowSchema,
  story: z.string().nullable(),
  gallery_file_ids: z.array(z.uuid()),
  social: SocialRowSchema,
  contact: ContactRowSchema,
  hours: WeeklyHoursRowSchema,
  holidays: z.array(HolidayRowSchema),
  service_areas: z.array(ServiceAreaRowSchema),
  delivery: DeliveryRowSchema,
  ordering_mode: z.enum(ORDERING_MODES),
  is_published: z.boolean(),
  seo: SeoRowSchema,
  version: z.number().int().positive(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type StorefrontRow = z.output<typeof StorefrontRowSchema>;

function deliveryFromRow(row: z.output<typeof DeliveryRowSchema>): StorefrontSettings['delivery'] {
  return {
    pickup: row.pickup,
    homeDelivery: row.homeDelivery,
    deliveryFee: Money.of(row.deliveryFeeMinor, row.currency),
    minimumOrder: Money.of(row.minimumOrderMinor, row.currency),
    freeDeliveryAbove:
      row.freeDeliveryAboveMinor === null
        ? null
        : Money.of(row.freeDeliveryAboveMinor, row.currency),
    estimatedMinutes: row.estimatedMinutes,
  };
}

function heroFromRow(row: z.output<typeof HeroRowSchema>): StorefrontSettings['hero'] {
  return { ...row, imageFileId: row.imageFileId === null ? null : asId<'FileId'>(row.imageFileId) };
}

function seoFromRow(row: z.output<typeof SeoRowSchema>): StorefrontSettings['seo'] {
  return {
    ...row,
    ogImageFileId: row.ogImageFileId === null ? null : asId<'FileId'>(row.ogImageFileId),
  };
}

export function toStorefrontProps(row: StorefrontRow): StorefrontProps {
  return {
    organizationId: asId<'OrganizationId'>(row.organization_id),
    themePreset: row.theme_preset,
    hero: heroFromRow(row.hero),
    story: row.story,
    galleryFileIds: row.gallery_file_ids.map((id) => asId<'FileId'>(id) as FileId),
    social: row.social,
    contact: row.contact,
    hours: row.hours,
    holidays: row.holidays,
    serviceAreas: row.service_areas,
    delivery: deliveryFromRow(row.delivery),
    orderingMode: row.ordering_mode,
    isPublished: row.is_published,
    seo: seoFromRow(row.seo),
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** The `p_settings` document of `marketplace_save_storefront` (snake_case keys, minor units). */
export function storefrontSettingsJson(s: StorefrontSettings): Record<string, unknown> {
  const d = s.delivery;
  return {
    theme_preset: s.themePreset,
    hero: s.hero,
    story: s.story,
    gallery_file_ids: s.galleryFileIds,
    social: s.social,
    contact: s.contact,
    hours: s.hours,
    holidays: s.holidays,
    service_areas: s.serviceAreas,
    delivery: {
      pickup: d.pickup,
      homeDelivery: d.homeDelivery,
      currency: d.deliveryFee.currency.code,
      deliveryFeeMinor: d.deliveryFee.amount.toString(),
      minimumOrderMinor: d.minimumOrder.amount.toString(),
      freeDeliveryAboveMinor:
        d.freeDeliveryAbove === null ? null : d.freeDeliveryAbove.amount.toString(),
      estimatedMinutes: d.estimatedMinutes,
    },
    ordering_mode: s.orderingMode,
    is_published: s.isPublished,
    seo: s.seo,
  };
}

export const StorefrontPublicRowSchema = z.object({
  business: DirectoryRowSchema,
  settings: z.object({
    hero: HeroRowSchema,
    story: z.string().nullable(),
    gallery_file_ids: z.array(z.uuid()),
    holidays: z.array(HolidayRowSchema),
    service_areas: z.array(ServiceAreaRowSchema),
    delivery: DeliveryRowSchema,
    seo: SeoRowSchema,
  }),
  rating: z.object({
    rating_avg: NumericSchema,
    rating_count: z.number().int(),
    histogram: HistogramRowSchema,
  }),
});

export function toPublicStorefront(
  row: z.output<typeof StorefrontPublicRowSchema>,
): PublicStorefront {
  const count = row.rating.rating_count;
  return {
    business: toDirectoryEntry(row.business),
    settings: {
      hero: heroFromRow(row.settings.hero),
      story: row.settings.story,
      galleryFileIds: row.settings.gallery_file_ids.map((id) => asId<'FileId'>(id) as FileId),
      holidays: row.settings.holidays,
      serviceAreas: row.settings.service_areas,
      delivery: deliveryFromRow(row.settings.delivery),
      seo: seoFromRow(row.settings.seo),
    },
    rating: {
      count,
      averageHundredths: Math.round(row.rating.rating_avg * 100),
      histogram: row.rating.histogram,
    },
  };
}
