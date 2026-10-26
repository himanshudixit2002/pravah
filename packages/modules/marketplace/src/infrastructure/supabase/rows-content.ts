import { asId, Money } from '@pravah/kernel';
import { z } from 'zod';
import { ANNOUNCEMENT_STATUSES, type AnnouncementProps } from '../../domain/announcement';
import { OFFER_END_REASONS, type LiveOffer } from '../../domain/live-offer';
import { type PublicAnnouncement } from '../../domain/ports';
import { type PublicProduct } from '../../domain/public-product';
import { type SearchDocument } from '../../domain/search-document';
import { AUDIENCES, DOCUMENT_KINDS, type FileId } from '../../domain/types';
import { type WinnerTickerEntry } from '../../domain/winner-ticker';
import { HistogramRowSchema, MinorSchema, NumericSchema, TimestampSchema } from './rows-common';
import { DirectoryRowSchema } from './rows-directory';

const fileIds = (ids: readonly string[]): FileId[] => ids.map((id) => asId<'FileId'>(id));

// --- public_products --------------------------------------------------------------------------------

export const PRODUCT_COLUMNS =
  'product_id, organization_id, slug, name, description, product_type, unit, price_minor, mrp_minor, currency, ' +
  'primary_image_file_id, image_file_ids, category_key, is_featured, collection_ids, tags, variants, rating_avg, ' +
  'rating_count, published_at, updated_at';

const VariantRowSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  options: z.record(z.string(), z.string()),
  priceMinor: MinorSchema,
  mrpMinor: MinorSchema.nullable(),
  isDefault: z.boolean(),
});

export const ProductRowSchema = z.object({
  product_id: z.uuid(),
  organization_id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  product_type: z.enum(['product', 'service']),
  unit: z.string(),
  price_minor: MinorSchema,
  mrp_minor: MinorSchema.nullable(),
  currency: z.string().length(3),
  primary_image_file_id: z.uuid().nullable(),
  image_file_ids: z.array(z.uuid()),
  category_key: z.string().nullable(),
  is_featured: z.boolean(),
  collection_ids: z.array(z.uuid()),
  tags: z.array(z.string()),
  variants: z.array(VariantRowSchema),
  rating_avg: NumericSchema,
  rating_count: z.number().int(),
  published_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type ProductRow = z.output<typeof ProductRowSchema>;

export function toPublicProduct(row: ProductRow): PublicProduct {
  return {
    productId: asId<'ProductId'>(row.product_id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    slug: row.slug,
    name: row.name,
    description: row.description,
    productType: row.product_type,
    unit: row.unit,
    price: Money.of(row.price_minor, row.currency),
    mrp: row.mrp_minor === null ? null : Money.of(row.mrp_minor, row.currency),
    primaryImageFileId:
      row.primary_image_file_id === null ? null : asId<'FileId'>(row.primary_image_file_id),
    imageFileIds: fileIds(row.image_file_ids),
    categoryKey: row.category_key,
    isFeatured: row.is_featured,
    collectionIds: row.collection_ids,
    tags: row.tags,
    variants: row.variants.map((v) => ({
      id: v.id,
      name: v.name,
      options: v.options,
      price: Money.of(v.priceMinor, row.currency),
      mrp: v.mrpMinor === null ? null : Money.of(v.mrpMinor, row.currency),
      isDefault: v.isDefault,
    })),
    ratingAverage: row.rating_avg,
    ratingCount: row.rating_count,
    publishedAt: row.published_at,
    updatedAt: row.updated_at,
  };
}

/** Upsert payload: catalog facts only, so the stored rating columns are kept on conflict. */
export function productToRow(p: PublicProduct): Record<string, unknown> {
  return {
    product_id: p.productId,
    organization_id: p.organizationId,
    slug: p.slug,
    name: p.name,
    description: p.description,
    product_type: p.productType,
    unit: p.unit,
    price_minor: p.price.amount.toString(),
    mrp_minor: p.mrp === null ? null : p.mrp.amount.toString(),
    currency: p.price.currency.code,
    primary_image_file_id: p.primaryImageFileId,
    image_file_ids: p.imageFileIds,
    category_key: p.categoryKey,
    is_featured: p.isFeatured,
    collection_ids: p.collectionIds,
    tags: p.tags,
    variants: p.variants.map((v) => ({
      id: v.id,
      name: v.name,
      options: v.options,
      priceMinor: v.price.amount.toString(),
      mrpMinor: v.mrp === null ? null : v.mrp.amount.toString(),
      isDefault: v.isDefault,
    })),
    published_at: p.publishedAt.toISOString(),
    updated_at: p.updatedAt.toISOString(),
  };
}

export const ProductPublicRowSchema = z.object({
  business: DirectoryRowSchema,
  product: ProductRowSchema,
});
export const BusinessProductRowSchema = z.object({
  product: ProductRowSchema,
  sort_num: NumericSchema,
});

// --- search_documents ------------------------------------------------------------------------------

export function documentToRow(d: SearchDocument): Record<string, unknown> {
  return {
    kind: d.kind,
    ref_id: d.refId,
    organization_id: d.organizationId,
    title: d.title.slice(0, 200),
    body: d.body,
    tags: d.tags,
    slug: d.slug,
    category_key: d.categoryKey,
    latitude: d.location?.latitude ?? null,
    longitude: d.location?.longitude ?? null,
    updated_at: d.updatedAt.toISOString(),
  };
}

export const SearchHitRowSchema = z.object({
  kind: z.enum(DOCUMENT_KINDS),
  ref_id: z.uuid(),
  organization_id: z.uuid(),
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
  slug: z.string(),
  category_key: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  updated_at: TimestampSchema,
  business_slug: z.string(),
  business_name: z.string(),
  score: NumericSchema,
  distance_km: NumericSchema.nullable(),
  sort_num: NumericSchema.nullable(),
  sort_text: z.string().nullable(),
  row_key: z.string(),
});

export const SuggestionRowSchema = z.object({
  kind: z.enum(DOCUMENT_KINDS),
  ref_id: z.uuid(),
  organization_id: z.uuid(),
  title: z.string(),
  business_slug: z.string(),
  slug: z.string(),
});

// --- live_offers, winner_ticker, business_ratings --------------------------------------------------

export const OFFER_COLUMNS =
  'campaign_id, organization_id, title, summary, type, starts_at, ends_at, is_active, end_reason, recent_grants, updated_at';

export const OfferRowSchema = z.object({
  campaign_id: z.uuid(),
  organization_id: z.uuid(),
  title: z.string(),
  summary: z.string().nullable(),
  type: z.string(),
  starts_at: TimestampSchema,
  ends_at: TimestampSchema.nullable(),
  is_active: z.boolean(),
  end_reason: z.enum(OFFER_END_REASONS).nullable(),
  recent_grants: z.number().int(),
  updated_at: TimestampSchema,
});

export function toLiveOffer(row: z.output<typeof OfferRowSchema>): LiveOffer {
  return {
    campaignId: asId<'CampaignId'>(row.campaign_id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    title: row.title,
    summary: row.summary,
    type: row.type,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    isActive: row.is_active,
    endReason: row.end_reason,
    recentGrants: row.recent_grants,
    updatedAt: row.updated_at,
  };
}

export function offerToJson(o: LiveOffer): Record<string, unknown> {
  return {
    campaign_id: o.campaignId,
    organization_id: o.organizationId,
    title: o.title,
    summary: o.summary,
    type: o.type,
    starts_at: o.startsAt.toISOString(),
    ends_at: o.endsAt?.toISOString() ?? null,
  };
}

export const WINNER_COLUMNS =
  'winner_id, organization_id, draw_id, masked_name, prize_name, announced_at';

export const WinnerRowSchema = z.object({
  winner_id: z.uuid(),
  organization_id: z.uuid(),
  draw_id: z.uuid(),
  masked_name: z.string(),
  prize_name: z.string(),
  announced_at: TimestampSchema,
});

export function toWinnerEntry(row: z.output<typeof WinnerRowSchema>): WinnerTickerEntry {
  return {
    winnerId: asId<'WinnerId'>(row.winner_id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    drawId: asId<'DrawId'>(row.draw_id),
    maskedName: row.masked_name,
    prizeName: row.prize_name,
    announcedAt: row.announced_at,
  };
}

export const RatingRowSchema = z.object({
  rating_avg: NumericSchema,
  rating_count: z.number().int(),
  histogram: HistogramRowSchema,
});

// --- announcements ---------------------------------------------------------------------------------

export const ANNOUNCEMENT_COLUMNS =
  'id, organization_id, title, body, media_file_ids, audience, segment_id, status, scheduled_for, published_at, ' +
  'delivery_summary, version, created_at, updated_at, created_by';

const DeliverySummaryRowSchema = z.object({
  candidates: z.number().int(),
  recipients: z.number().int(),
  skippedNoConsent: z.number().int(),
  skippedNotLinked: z.number().int(),
  skippedCapped: z.number().int(),
});

export const AnnouncementRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  title: z.string(),
  body: z.string(),
  media_file_ids: z.array(z.uuid()),
  audience: z.enum(AUDIENCES),
  segment_id: z.uuid().nullable(),
  status: z.enum(ANNOUNCEMENT_STATUSES),
  scheduled_for: TimestampSchema.nullable(),
  published_at: TimestampSchema.nullable(),
  delivery_summary: DeliverySummaryRowSchema.nullable(),
  version: z.number().int().positive(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
  created_by: z.uuid().nullable(),
});

export function toAnnouncementProps(
  row: z.output<typeof AnnouncementRowSchema>,
): AnnouncementProps {
  return {
    id: asId<'AnnouncementId'>(row.id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    title: row.title,
    body: row.body,
    mediaFileIds: fileIds(row.media_file_ids),
    audience: row.audience,
    segmentId: row.segment_id === null ? null : asId<'SegmentId'>(row.segment_id),
    status: row.status,
    scheduledFor: row.scheduled_for,
    publishedAt: row.published_at,
    delivery: row.delivery_summary,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by === null ? null : asId<'UserId'>(row.created_by),
  };
}

/** Columns a member may write directly (drafts and schedules; the guard trigger refuses the rest). */
export function announcementToRow(p: AnnouncementProps): Record<string, unknown> {
  return {
    id: p.id,
    organization_id: p.organizationId,
    title: p.title,
    body: p.body,
    media_file_ids: p.mediaFileIds,
    audience: p.audience,
    segment_id: p.segmentId,
    status: p.status,
    scheduled_for: p.scheduledFor?.toISOString() ?? null,
  };
}

export const PublicAnnouncementRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  business_slug: z.string(),
  business_name: z.string(),
  business_logo_file_id: z.uuid().nullable(),
  title: z.string(),
  body: z.string(),
  media_file_ids: z.array(z.uuid()),
  published_at: TimestampSchema,
  sort_num: NumericSchema,
});

export function toPublicAnnouncement(
  row: z.output<typeof PublicAnnouncementRowSchema>,
): PublicAnnouncement {
  return {
    id: asId<'AnnouncementId'>(row.id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    businessSlug: row.business_slug,
    businessName: row.business_name,
    businessLogoFileId:
      row.business_logo_file_id === null ? null : asId<'FileId'>(row.business_logo_file_id),
    title: row.title,
    body: row.body,
    mediaFileIds: fileIds(row.media_file_ids),
    publishedAt: row.published_at,
  };
}

// --- follows, recent searches, sitemap -------------------------------------------------------------

export const FollowRowSchema = z.object({ organization_id: z.uuid(), created_at: TimestampSchema });
export const RecentSearchRowSchema = z.object({ query: z.string(), searched_at: TimestampSchema });
export const SitemapRowSchema = z.object({
  business_slug: z.string(),
  slug: z.string(),
  updated_at: TimestampSchema,
  row_id: z.string(),
  sort_num: NumericSchema,
});
export const ListDirectoryRowSchema = z.object({
  entry: DirectoryRowSchema,
  distance_km: NumericSchema.nullable(),
  sort_num: NumericSchema.nullable(),
  sort_text: z.string().nullable(),
});
