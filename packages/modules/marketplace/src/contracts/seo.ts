import { z } from 'zod';
import { CHANGE_FREQUENCIES, SITEMAP_SECTIONS } from '../domain/sitemap';
import { OG_IMAGE_KINDS } from '../domain/og-image';
import { CategoryKeySchema, IsoDateTimeSchema, UuidSchema } from './common';
import { ThemePresetSchema } from './storefront';

const SlugField = z.string().trim().min(1).max(60);

/** Which public page the JSON-LD is for; absolute URLs are built from the configured site URL. */
export const BuildJsonLdInputSchema = z.discriminatedUnion('page', [
  z.object({ page: z.literal('storefront'), slug: SlugField }),
  z.object({
    page: z.literal('product'),
    slug: SlugField,
    productSlug: z.string().trim().min(1).max(120),
  }),
  z.object({ page: z.literal('offer'), slug: SlugField, campaignId: UuidSchema }),
  z.object({ page: z.literal('category'), categoryKey: CategoryKeySchema }),
]);
export type BuildJsonLdInput = z.input<typeof BuildJsonLdInputSchema>;

/** One or more JSON-LD documents; serialise with `serializeJsonLd` before inlining. */
export const JsonLdDocumentsDtoSchema = z.array(z.record(z.string(), z.unknown()));

export const ListSitemapEntriesInputSchema = z.object({
  section: z.enum(SITEMAP_SECTIONS),
  limit: z.number().int().min(1).max(50_000).optional(),
  cursor: z.string().min(1).max(1000).optional(),
});
export type ListSitemapEntriesInput = z.input<typeof ListSitemapEntriesInputSchema>;

export const SitemapEntryDtoSchema = z.object({
  path: z.string(),
  url: z.string(),
  lastModified: IsoDateTimeSchema.nullable(),
  changeFrequency: z.enum(CHANGE_FREQUENCIES),
  priority: z.number().min(0).max(1),
});
export type SitemapEntryDto = z.infer<typeof SitemapEntryDtoSchema>;

export const SitemapPageDtoSchema = z.object({
  entries: z.array(SitemapEntryDtoSchema),
  nextCursor: z.string().nullable(),
});
export type SitemapPageDto = z.infer<typeof SitemapPageDtoSchema>;

export const OgImageInputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('storefront'), slug: SlugField }),
  z.object({
    kind: z.literal('product'),
    slug: SlugField,
    productSlug: z.string().trim().min(1).max(120),
  }),
  z.object({ kind: z.literal('offer'), slug: SlugField, campaignId: UuidSchema }),
]);
export type OgImageInput = z.input<typeof OgImageInputSchema>;

export const OgBadgeDtoSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('verified') }),
  z.object({
    kind: z.literal('rating'),
    average: z.string(),
    count: z.number().int().nonnegative(),
  }),
  z.object({ kind: z.literal('price'), price: z.string(), mrp: z.string().nullable() }),
  z.object({ kind: z.literal('ends'), endsAt: IsoDateTimeSchema }),
  z.object({ kind: z.literal('offers') }),
]);

export const OgImageDtoSchema = z.object({
  kind: z.enum(OG_IMAGE_KINDS),
  title: z.string(),
  subtitle: z.string().nullable(),
  imageUrl: z.string().nullable(),
  logoUrl: z.string().nullable(),
  themePreset: ThemePresetSchema,
  brandColor: z.string().nullable(),
  badges: z.array(OgBadgeDtoSchema),
});
export type OgImageDto = z.infer<typeof OgImageDtoSchema>;
