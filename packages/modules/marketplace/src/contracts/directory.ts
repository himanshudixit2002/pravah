import { z } from 'zod';
import { DIRECTORY_SORTS, DOCUMENT_KINDS, MARKETPLACE_LIMITS } from '../domain/types';
import {
  CategoryKeySchema,
  GeoPointSchema,
  IsoDateTimeSchema,
  PageInputSchema,
  RatingSummarySchema,
  UuidSchema,
  pageSchema,
} from './common';
import {
  ContactSettingsSchema,
  OrderingModeSchema,
  SocialLinksSchema,
  ThemePresetSchema,
  WeeklyHoursSchema,
} from './storefront';

export const DirectorySortSchema = z.enum(DIRECTORY_SORTS);
export const DocumentKindSchema = z.enum(DOCUMENT_KINDS);

/** Filters of the directory, the search page and category landing pages. */
export const DirectoryFiltersInputSchema = z.object({
  category: CategoryKeySchema.optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  radiusKm: z.number().positive().max(MARKETPLACE_LIMITS.radiusKmMax).optional(),
  city: z.string().trim().min(1).max(MARKETPLACE_LIMITS.cityNameMax).optional(),
  openNow: z.boolean().optional(),
  verified: z.boolean().optional(),
  hasOffers: z.boolean().optional(),
  minRating: z.number().min(0).max(5).optional(),
});
export type DirectoryFiltersInput = z.input<typeof DirectoryFiltersInputSchema>;

export const ListDirectoryInputSchema = DirectoryFiltersInputSchema.extend(
  PageInputSchema.shape,
).extend({
  sort: DirectorySortSchema.optional(),
});
export type ListDirectoryInput = z.input<typeof ListDirectoryInputSchema>;

export const DirectoryMapInputSchema = DirectoryFiltersInputSchema.extend({
  limit: z.number().int().min(1).max(MARKETPLACE_LIMITS.mapPointsMax).optional(),
});
export type DirectoryMapInput = z.input<typeof DirectoryMapInputSchema>;

export const SearchInputSchema = DirectoryFiltersInputSchema.extend(PageInputSchema.shape).extend({
  query: z
    .string()
    .trim()
    .min(MARKETPLACE_LIMITS.suggestPrefixMin)
    .max(MARKETPLACE_LIMITS.searchQueryMax),
  kind: DocumentKindSchema.optional(),
  sort: DirectorySortSchema.optional(),
});
export type SearchInput = z.input<typeof SearchInputSchema>;

export const SuggestInputSchema = z.object({
  prefix: z
    .string()
    .trim()
    .min(MARKETPLACE_LIMITS.suggestPrefixMin)
    .max(MARKETPLACE_LIMITS.searchQueryMax),
  limit: z.number().int().min(1).max(MARKETPLACE_LIMITS.suggestLimitMax).optional(),
});
export type SuggestInput = z.input<typeof SuggestInputSchema>;

export const RecordRecentSearchInputSchema = z.object({
  query: z.string().trim().min(1).max(MARKETPLACE_LIMITS.searchQueryMax),
});
export type RecordRecentSearchInput = z.input<typeof RecordRecentSearchInputSchema>;

export const BusinessLocationDtoSchema = z.object({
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

/** A business card: everything public about a listed business. */
export const BusinessCardDtoSchema = z.object({
  organizationId: UuidSchema,
  slug: z.string(),
  displayName: z.string(),
  tagline: z.string().nullable(),
  categories: z.array(z.string()),
  primaryCategory: z.string().nullable(),
  city: z.string().nullable(),
  stateCode: z.string().nullable(),
  location: GeoPointSchema.nullable(),
  isVerified: z.boolean(),
  rating: RatingSummarySchema,
  hasLiveOffers: z.boolean(),
  isFeatured: z.boolean(),
  followerCount: z.number().int().nonnegative(),
  joinedAt: IsoDateTimeSchema,
  logoFileId: UuidSchema.nullable(),
  coverFileId: UuidSchema.nullable(),
  brandColor: z.string().nullable(),
  themePreset: ThemePresetSchema,
  orderingMode: OrderingModeSchema,
  isOpenNow: z.boolean(),
  distanceKm: z.number().nonnegative().nullable(),
  path: z.string(),
});
export type BusinessCardDto = z.infer<typeof BusinessCardDtoSchema>;

/** The storefront header adds contact, links, hours and every location. */
export const BusinessDetailDtoSchema = BusinessCardDtoSchema.extend({
  contact: ContactSettingsSchema,
  social: SocialLinksSchema,
  hours: WeeklyHoursSchema,
  holidays: z.array(z.string()),
  timezone: z.string(),
  locations: z.array(BusinessLocationDtoSchema),
  todayHours: z.array(z.object({ open: z.string(), close: z.string() })),
});
export type BusinessDetailDto = z.infer<typeof BusinessDetailDtoSchema>;

export const DirectoryPageDtoSchema = pageSchema(BusinessCardDtoSchema);
export type DirectoryPageDto = z.infer<typeof DirectoryPageDtoSchema>;

export const MapPointDtoSchema = z.object({
  organizationId: UuidSchema,
  slug: z.string(),
  displayName: z.string(),
  primaryCategory: z.string().nullable(),
  location: GeoPointSchema,
  isVerified: z.boolean(),
  hasLiveOffers: z.boolean(),
});
export type MapPointDto = z.infer<typeof MapPointDtoSchema>;

export const SearchHitDtoSchema = z.object({
  kind: DocumentKindSchema,
  refId: UuidSchema,
  organizationId: UuidSchema,
  title: z.string(),
  snippet: z.string(),
  categoryKey: z.string().nullable(),
  businessSlug: z.string(),
  businessName: z.string(),
  path: z.string(),
  score: z.number().min(0).max(1),
  distanceKm: z.number().nonnegative().nullable(),
});
export type SearchHitDto = z.infer<typeof SearchHitDtoSchema>;

export const SearchPageDtoSchema = pageSchema(SearchHitDtoSchema);
export type SearchPageDto = z.infer<typeof SearchPageDtoSchema>;

export const SuggestionDtoSchema = z.object({
  kind: DocumentKindSchema,
  title: z.string(),
  path: z.string(),
});
export type SuggestionDto = z.infer<typeof SuggestionDtoSchema>;

export const RecentSearchDtoSchema = z.object({ query: z.string(), searchedAt: IsoDateTimeSchema });
export type RecentSearchDto = z.infer<typeof RecentSearchDtoSchema>;

export const CategoryDtoSchema = z.object({
  key: z.string(),
  parentKey: z.string().nullable(),
  name: z.object({ en: z.string(), hi: z.string() }),
  businessCount: z.number().int().nonnegative(),
  path: z.string(),
});
export type CategoryDto = z.infer<typeof CategoryDtoSchema>;

export const CategoryPageInputSchema = DirectoryFiltersInputSchema.omit({ category: true })
  .extend(PageInputSchema.shape)
  .extend({ categoryKey: CategoryKeySchema, sort: DirectorySortSchema.optional() });
export type CategoryPageInput = z.input<typeof CategoryPageInputSchema>;

export const SetFeaturedInputSchema = z.object({
  organizationId: UuidSchema,
  featured: z.boolean(),
});
export type SetFeaturedInput = z.input<typeof SetFeaturedInputSchema>;

export const RefreshListingInputSchema = z.object({ organizationId: UuidSchema });
export type RefreshListingInput = z.input<typeof RefreshListingInputSchema>;

export const JobInputSchema = z.object({ limit: z.number().int().min(1).max(500).optional() });
export type JobInput = z.input<typeof JobInputSchema>;
