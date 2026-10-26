import { type Id } from '@pravah/kernel';

export type AnnouncementId = Id<'AnnouncementId'>;
export type CampaignId = Id<'CampaignId'>;
export type ProductId = Id<'ProductId'>;
export type FileId = Id<'FileId'>;
export type SegmentId = Id<'SegmentId'>;
export type ReviewId = Id<'ReviewId'>;
export type DrawId = Id<'DrawId'>;
export type WinnerId = Id<'WinnerId'>;

/** Storefront looks that stay inside the design system. Only `calm` is free; the rest need `marketplace.custom_theme`. */
export const THEME_PRESETS = ['calm', 'bold', 'festive', 'minimal'] as const;
export type ThemePreset = (typeof THEME_PRESETS)[number];
export const DEFAULT_THEME_PRESET: ThemePreset = 'calm';

/** How a storefront takes orders (SPEC: enquiry only, pay at the store or on delivery, or pay online). */
export const ORDERING_MODES = ['enquiry', 'pay_at_store_or_delivery', 'pay_online'] as const;
export type OrderingMode = (typeof ORDERING_MODES)[number];

export const DOCUMENT_KINDS = ['business', 'product', 'offer'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const AUDIENCES = ['followers', 'segment'] as const;
export type Audience = (typeof AUDIENCES)[number];

export const DIRECTORY_SORTS = [
  'relevance',
  'featured',
  'distance',
  'rating',
  'newest',
  'name',
] as const;
export type DirectorySort = (typeof DIRECTORY_SORTS)[number];

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const SOCIAL_PLATFORMS = [
  'instagram',
  'facebook',
  'youtube',
  'x',
  'linkedin',
  'google_maps',
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const SERVICE_AREA_KINDS = ['pincode', 'city'] as const;
export type ServiceAreaKind = (typeof SERVICE_AREA_KINDS)[number];

/** Sizes the domain, the contracts and the SQL checks agree on. */
export const MARKETPLACE_LIMITS = {
  storyMax: 4000,
  heroTitleMax: 80,
  heroSubtitleMax: 160,
  ctaLabelMax: 30,
  galleryMax: 12,
  rangesPerDayMax: 4,
  holidaysMax: 60,
  holidayLabelMax: 60,
  serviceAreasMax: 50,
  cityNameMax: 80,
  seoTitleMax: 70,
  seoDescriptionMax: 160,
  seoKeywordsMax: 10,
  seoKeywordMax: 40,
  urlMax: 300,
  estimatedMinutesMax: 1440,
  announcementTitleMax: 120,
  announcementBodyMax: 2000,
  announcementMediaMax: 4,
  scheduleHorizonDays: 90,
  searchQueryMax: 100,
  suggestPrefixMin: 2,
  suggestLimitMax: 10,
  recentSearchesKept: 10,
  radiusKmMax: 100,
  pageSizeMax: 50,
  mapPointsMax: 500,
  documentBodyMax: 2000,
  documentTagsMax: 20,
} as const;
