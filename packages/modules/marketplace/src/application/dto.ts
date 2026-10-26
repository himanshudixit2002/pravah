import { type Money } from '@pravah/kernel';
import { type AnnouncementDto, type PublicAnnouncementDto } from '../contracts/announcements';
import { type LiveOfferDto, type PublicProductDto, type WinnerDto } from '../contracts/catalog';
import { type MoneyDto } from '../contracts/common';
import {
  type BusinessCardDto,
  type BusinessDetailDto,
  type CategoryDto,
  type MapPointDto,
  type SearchHitDto,
} from '../contracts/directory';
import { type OgImageDto } from '../contracts/seo';
import { type StorefrontDto, type StorefrontSettingsDto } from '../contracts/storefront';
import { type Announcement } from '../domain/announcement';
import { type CategoryNode } from '../domain/category-taxonomy';
import { type DirectoryEntry, type PlanFlags } from '../domain/directory-entry';
import { isLive, type LiveOffer } from '../domain/live-offer';
import { type OgImageData } from '../domain/og-image';
import { openingStatus, type WeeklyHours } from '../domain/opening-hours';
import { type MapPoint, type PublicAnnouncement, type SearchHit } from '../domain/ports';
import { type PublicProduct } from '../domain/public-product';
import { documentPath } from '../domain/search-document';
import { type StorefrontSettings } from '../domain/storefront';
import { type DeliveryOptions } from '../domain/storefront-settings';
import { WEEKDAYS } from '../domain/types';
import { type WinnerTickerEntry } from '../domain/winner-ticker';

export function toMoneyDto(money: Money): MoneyDto {
  return money.toJSON();
}

/** Mutable copies for the DTO (domain hours are deeply readonly). */
export function toHoursDto(hours: WeeklyHours): StorefrontSettingsDto['hours'] {
  const out: StorefrontSettingsDto['hours'] = {};
  for (const day of WEEKDAYS) {
    const ranges = hours[day];
    if (ranges !== undefined) out[day] = ranges.map((r) => ({ open: r.open, close: r.close }));
  }
  return out;
}

export function toOgImageDto(data: OgImageData): OgImageDto {
  return { ...data, badges: data.badges.map((b) => ({ ...b })) };
}

export function toBusinessCardDto(
  entry: DirectoryEntry,
  now: Date,
  distanceKm: number | null = null,
): BusinessCardDto {
  return {
    organizationId: entry.organizationId,
    slug: entry.slug,
    displayName: entry.displayName,
    tagline: entry.tagline,
    categories: [...entry.categories],
    primaryCategory: entry.primaryCategory,
    city: entry.city,
    stateCode: entry.stateCode,
    location: entry.location,
    isVerified: entry.isVerified,
    rating: { average: entry.ratingAverage, count: entry.ratingCount },
    hasLiveOffers: entry.hasLiveOffers,
    isFeatured: entry.isFeatured,
    followerCount: entry.followerCount,
    joinedAt: entry.joinedAt.toISOString(),
    logoFileId: entry.logoFileId,
    coverFileId: entry.coverFileId,
    brandColor: entry.brandColor,
    themePreset: entry.themePreset,
    orderingMode: entry.orderingMode,
    isOpenNow: openingStatus(entry.hours, entry.holidays, entry.timezone, now).isOpen,
    distanceKm,
    path: documentPath('business', entry.slug, entry.slug),
  };
}

export function toBusinessDetailDto(entry: DirectoryEntry, now: Date): BusinessDetailDto {
  const status = openingStatus(entry.hours, entry.holidays, entry.timezone, now);
  return {
    ...toBusinessCardDto(entry, now),
    contact: entry.contact,
    social: entry.social,
    hours: toHoursDto(entry.hours),
    holidays: [...entry.holidays],
    timezone: entry.timezone,
    locations: entry.locations.map((l) => ({ ...l })),
    todayHours: status.todayRanges.map((r) => ({ open: r.open, close: r.close })),
  };
}

export function toMapPointDto(point: MapPoint): MapPointDto {
  return { ...point, location: { ...point.location } };
}

export function toPublicProductDto(product: PublicProduct, businessSlug: string): PublicProductDto {
  return {
    productId: product.productId,
    organizationId: product.organizationId,
    slug: product.slug,
    name: product.name,
    description: product.description,
    productType: product.productType,
    unit: product.unit,
    price: toMoneyDto(product.price),
    mrp: product.mrp === null ? null : toMoneyDto(product.mrp),
    primaryImageFileId: product.primaryImageFileId,
    imageFileIds: [...product.imageFileIds],
    categoryKey: product.categoryKey,
    isFeatured: product.isFeatured,
    collectionIds: [...product.collectionIds],
    tags: [...product.tags],
    variants: product.variants.map((v) => ({
      id: v.id,
      name: v.name,
      options: { ...v.options },
      price: toMoneyDto(v.price),
      mrp: v.mrp === null ? null : toMoneyDto(v.mrp),
      isDefault: v.isDefault,
    })),
    rating: { average: product.ratingAverage, count: product.ratingCount },
    publishedAt: product.publishedAt.toISOString(),
    path: documentPath('product', businessSlug, product.slug),
  };
}

export function toLiveOfferDto(
  offer: LiveOffer,
  business: DirectoryEntry | null,
  now: Date,
): LiveOfferDto {
  return {
    campaignId: offer.campaignId,
    organizationId: offer.organizationId,
    businessSlug: business?.slug ?? null,
    businessName: business?.displayName ?? null,
    title: offer.title,
    summary: offer.summary,
    type: offer.type,
    startsAt: offer.startsAt.toISOString(),
    endsAt: offer.endsAt?.toISOString() ?? null,
    isLive: isLive(offer, now),
    path: business === null ? null : documentPath('offer', business.slug, offer.campaignId),
  };
}

export function toWinnerDto(entry: WinnerTickerEntry, business: DirectoryEntry | null): WinnerDto {
  return {
    winnerId: entry.winnerId,
    organizationId: entry.organizationId,
    businessSlug: business?.slug ?? null,
    businessName: business?.displayName ?? null,
    drawId: entry.drawId,
    maskedName: entry.maskedName,
    prizeName: entry.prizeName,
    announcedAt: entry.announcedAt.toISOString(),
  };
}

export function toAnnouncementDto(announcement: Announcement): AnnouncementDto {
  const p = announcement.props;
  return {
    id: p.id,
    organizationId: p.organizationId,
    title: p.title,
    body: p.body,
    mediaFileIds: [...p.mediaFileIds],
    audience: p.audience,
    segmentId: p.segmentId,
    status: p.status,
    scheduledFor: p.scheduledFor?.toISOString() ?? null,
    publishedAt: p.publishedAt?.toISOString() ?? null,
    delivery: p.delivery === null ? null : { ...p.delivery },
    version: p.version,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function toPublicAnnouncementDto(announcement: PublicAnnouncement): PublicAnnouncementDto {
  return {
    id: announcement.id,
    organizationId: announcement.organizationId,
    businessSlug: announcement.businessSlug,
    businessName: announcement.businessName,
    businessLogoFileId: announcement.businessLogoFileId,
    title: announcement.title,
    body: announcement.body,
    mediaFileIds: [...announcement.mediaFileIds],
    publishedAt: announcement.publishedAt.toISOString(),
    path: documentPath('business', announcement.businessSlug, announcement.businessSlug),
  };
}

export function toSearchHitDto(hit: SearchHit): SearchHitDto {
  const d = hit.document;
  return {
    kind: d.kind,
    refId: d.refId,
    organizationId: d.organizationId,
    title: d.title,
    snippet: d.body.slice(0, 160),
    categoryKey: d.categoryKey,
    businessSlug: hit.businessSlug,
    businessName: hit.businessName,
    path: documentPath(d.kind, hit.businessSlug, d.slug),
    score: hit.score,
    distanceKm: hit.distanceKm,
  };
}

export function toCategoryDto(
  node: CategoryNode,
  counts: ReadonlyMap<string, number>,
): CategoryDto {
  return {
    key: node.key,
    parentKey: node.parentKey,
    name: { ...node.name },
    businessCount: counts.get(node.key) ?? 0,
    path: `/c/${node.key}`,
  };
}

export function toDeliveryDto(delivery: DeliveryOptions): StorefrontSettingsDto['delivery'] {
  return {
    pickup: delivery.pickup,
    homeDelivery: delivery.homeDelivery,
    deliveryFee: toMoneyDto(delivery.deliveryFee),
    minimumOrder: toMoneyDto(delivery.minimumOrder),
    freeDeliveryAbove:
      delivery.freeDeliveryAbove === null ? null : toMoneyDto(delivery.freeDeliveryAbove),
    estimatedMinutes: delivery.estimatedMinutes,
  };
}

export function toStorefrontSettingsDto(settings: StorefrontSettings): StorefrontSettingsDto {
  return {
    themePreset: settings.themePreset,
    hero: { ...settings.hero },
    story: settings.story,
    galleryFileIds: [...settings.galleryFileIds],
    social: { ...settings.social },
    contact: { ...settings.contact },
    hours: toHoursDto(settings.hours),
    holidays: settings.holidays.map((h) => ({ ...h })),
    serviceAreas: settings.serviceAreas.map((a) => ({ ...a })),
    delivery: toDeliveryDto(settings.delivery),
    orderingMode: settings.orderingMode,
    isPublished: settings.isPublished,
    seo: { ...settings.seo, keywords: [...settings.seo.keywords] },
  };
}

export function toStorefrontDto(
  props: StorefrontSettings & { organizationId: string; version: number; updatedAt: Date },
  plan: PlanFlags,
): StorefrontDto {
  return {
    ...toStorefrontSettingsDto(props),
    organizationId: props.organizationId,
    version: props.version,
    updatedAt: props.version === 0 ? null : props.updatedAt.toISOString(),
    plan: { customThemeAllowed: plan.customTheme, priorityPlacement: plan.priority },
  };
}
