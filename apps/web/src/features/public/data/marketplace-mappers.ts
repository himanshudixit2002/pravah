import {
  type BusinessCardDto,
  type BusinessDetailDto,
  type CategoryDto,
  type CategoryNode,
  type CategoryPageDto,
  type HomeFeedDto,
  type LiveOfferDto,
  type MapPointDto,
  type OfferPageDto,
  type ProductPageDto,
  type PublicAnnouncementDto,
  type PublicProductDto,
  type PublicStorefrontDto,
  type SearchHitDto,
  type SuggestionDto,
  type WinnerDto,
} from '@pravah/marketplace';
import {
  type AnnouncementView,
  type BusinessCardView,
  type BusinessDetailView,
  type CategoryPageView,
  type CategoryView,
  type HomeFeedView,
  type ImageView,
  type LocalizedName,
  type LocationView,
  type MapPointView,
  type OfferCardView,
  type OfferPageView,
  type PersonalHomeView,
  type ProductCardView,
  type ProductDetailView,
  type ProductPageView,
  type RatingHistogram,
  type SearchHitView,
  type StorefrontView,
  type SuggestionView,
  type WinnerView,
} from '../model/types';

/**
 * Marketplace DTOs → public view models. Pure: file ids resolve through the `images` lookup the
 * caller filled beforehand (one parallel pass per page), category names through the taxonomy.
 */
export interface MapContext {
  /** A public image for a file id, or `null` when it is missing or not public. */
  readonly image: (fileId: string | null, alt: string) => ImageView | null;
  readonly categoryNames: ReadonlyMap<string, LocalizedName>;
}

export function categoryNameMap(nodes: readonly CategoryNode[]): ReadonlyMap<string, LocalizedName> {
  return new Map(nodes.map((node) => [node.key, { en: node.name.en, hi: node.name.hi }]));
}

export function toBusinessCard(dto: BusinessCardDto, context: MapContext): BusinessCardView {
  return {
    id: dto.organizationId,
    slug: dto.slug,
    name: dto.displayName,
    tagline: dto.tagline,
    categories: [...dto.categories],
    primaryCategory: dto.primaryCategory,
    categoryName: dto.primaryCategory ? (context.categoryNames.get(dto.primaryCategory) ?? null) : null,
    city: dto.city,
    location: dto.location,
    isVerified: dto.isVerified,
    rating: { average: dto.rating.average, count: dto.rating.count },
    hasLiveOffers: dto.hasLiveOffers,
    isFeatured: dto.isFeatured,
    isOpenNow: dto.isOpenNow,
    followerCount: dto.followerCount,
    distanceKm: dto.distanceKm,
    joinedAt: dto.joinedAt,
    logo: context.image(dto.logoFileId, dto.displayName),
    cover: context.image(dto.coverFileId, dto.displayName),
    themePreset: dto.themePreset,
    orderingMode: dto.orderingMode,
    href: dto.path,
  };
}

function toLocation(location: BusinessDetailDto['locations'][number]): LocationView {
  return {
    id: location.branchId,
    name: location.name,
    line1: location.line1,
    line2: location.line2,
    city: location.city,
    state: location.state,
    postalCode: location.postalCode,
    location:
      location.latitude !== null && location.longitude !== null
        ? { latitude: location.latitude, longitude: location.longitude }
        : null,
    phone: location.phone,
    isPrimary: location.isPrimary,
  };
}

export function toBusinessDetail(dto: BusinessDetailDto, context: MapContext): BusinessDetailView {
  return {
    ...toBusinessCard(dto, context),
    contact: { ...dto.contact },
    social: { ...dto.social },
    hours: dto.hours,
    todayHours: dto.todayHours.map((range) => ({ open: range.open, close: range.close })),
    holidays: [...dto.holidays],
    timezone: dto.timezone,
    locations: dto.locations.map(toLocation),
  };
}

export function toProductCard(dto: PublicProductDto, context: MapContext): ProductCardView {
  return {
    id: dto.productId,
    slug: dto.slug,
    name: dto.name,
    productType: dto.productType,
    price: dto.price,
    mrp: dto.mrp,
    image: context.image(dto.primaryImageFileId ?? dto.imageFileIds[0] ?? null, dto.name),
    isFeatured: dto.isFeatured,
    rating: { average: dto.rating.average, count: dto.rating.count },
    href: dto.path,
  };
}

export function toProductDetail(dto: PublicProductDto, context: MapContext): ProductDetailView {
  const images = dto.imageFileIds
    .map((fileId) => context.image(fileId, dto.name))
    .filter((image): image is ImageView => image !== null);
  return {
    ...toProductCard(dto, context),
    description: dto.description,
    unit: dto.unit,
    images,
    variants: dto.variants.map((variant) => ({
      id: variant.id,
      name: variant.name,
      options: { ...variant.options },
      price: variant.price,
      mrp: variant.mrp,
      isDefault: variant.isDefault,
    })),
    tags: [...dto.tags],
    categoryKey: dto.categoryKey,
    publishedAt: dto.publishedAt,
  };
}

export function toOfferCard(dto: LiveOfferDto): OfferCardView {
  return {
    campaignId: dto.campaignId,
    title: dto.title,
    summary: dto.summary,
    type: dto.type,
    startsAt: dto.startsAt,
    endsAt: dto.endsAt,
    isLive: dto.isLive,
    business: dto.businessSlug && dto.businessName ? { slug: dto.businessSlug, name: dto.businessName } : null,
    href: dto.path,
  };
}

export function toWinner(dto: WinnerDto): WinnerView {
  return {
    id: dto.winnerId,
    maskedName: dto.maskedName,
    prizeName: dto.prizeName,
    announcedAt: dto.announcedAt,
    drawId: dto.drawId,
    business: dto.businessSlug && dto.businessName ? { slug: dto.businessSlug, name: dto.businessName } : null,
    // Opt-in winner photos come from engagement, not the marketplace ticker.
    photo: null,
  };
}

export function toCategory(dto: CategoryDto): CategoryView {
  return { key: dto.key, parentKey: dto.parentKey, name: { en: dto.name.en, hi: dto.name.hi }, businessCount: dto.businessCount, href: dto.path };
}

export function toAnnouncement(dto: PublicAnnouncementDto, context: MapContext): AnnouncementView {
  return {
    id: dto.id,
    title: dto.title,
    body: dto.body,
    media: dto.mediaFileIds
      .map((fileId) => context.image(fileId, dto.title))
      .filter((image): image is ImageView => image !== null),
    publishedAt: dto.publishedAt,
    business: { slug: dto.businessSlug, name: dto.businessName },
  };
}

function toHistogram(histogram: PublicStorefrontDto['ratingHistogram']): RatingHistogram {
  return [histogram['1'], histogram['2'], histogram['3'], histogram['4'], histogram['5']];
}

export function toStorefront(dto: PublicStorefrontDto, context: MapContext): StorefrontView {
  return {
    business: toBusinessDetail(dto.business, context),
    hero: {
      title: dto.hero.title,
      subtitle: dto.hero.subtitle,
      image: context.image(dto.hero.imageFileId, dto.business.displayName),
      ctaLabel: dto.hero.ctaLabel,
    },
    story: dto.story,
    gallery: dto.galleryFileIds
      .map((fileId) => context.image(fileId, dto.business.displayName))
      .filter((image): image is ImageView => image !== null),
    delivery: {
      pickup: dto.delivery.pickup,
      homeDelivery: dto.delivery.homeDelivery,
      deliveryFee: dto.delivery.deliveryFee,
      minimumOrder: dto.delivery.minimumOrder,
      freeDeliveryAbove: dto.delivery.freeDeliveryAbove,
      estimatedMinutes: dto.delivery.estimatedMinutes,
    },
    seo: { title: dto.seo.title, description: dto.seo.description, keywords: [...dto.seo.keywords] },
    ratingHistogram: toHistogram(dto.ratingHistogram),
    products: dto.products.map((product) => toProductCard(product, context)),
    offers: dto.offers.map(toOfferCard),
    announcements: dto.announcements.map((announcement) => toAnnouncement(announcement, context)),
  };
}

export function toProductPage(dto: ProductPageDto, context: MapContext): ProductPageView {
  return { business: toBusinessCard(dto.business, context), product: toProductDetail(dto.product, context) };
}

export function toOfferPage(dto: OfferPageDto, context: MapContext): OfferPageView {
  return { business: toBusinessCard(dto.business, context), offer: toOfferCard(dto.offer) };
}

export function toCategoryPage(dto: CategoryPageDto, context: MapContext): CategoryPageView {
  return {
    category: toCategory(dto.category),
    trail: dto.trail.map(toCategory),
    children: dto.children.map(toCategory),
    businesses: {
      items: dto.businesses.items.map((business) => toBusinessCard(business, context)),
      nextCursor: dto.businesses.nextCursor,
    },
    products: dto.products.map((product) => toProductCard(product, context)),
  };
}

export function toHomeFeed(dto: HomeFeedDto, context: MapContext): HomeFeedView {
  return {
    categories: dto.categories.map(toCategory),
    featured: dto.featured.map((business) => toBusinessCard(business, context)),
    newlyJoined: dto.newlyJoined.map((business) => toBusinessCard(business, context)),
    liveCampaigns: dto.liveCampaigns.map(toOfferCard),
    trendingOffers: dto.trendingOffers.map(toOfferCard),
    recentWinners: dto.recentWinners.map(toWinner),
  };
}

export function toPersonalHome(personal: NonNullable<HomeFeedDto['personal']>, context: MapContext): PersonalHomeView {
  return {
    following: personal.following.map((business) => toBusinessCard(business, context)),
    expiringVouchers: personal.expiringVouchers.map((voucher) => ({
      id: voucher.voucherId,
      businessName: voucher.businessName,
      title: voucher.title,
      value: voucher.value,
      expiresAt: voucher.expiresAt,
    })),
    upcomingDraws: personal.upcomingDraws.map((draw) => ({
      id: draw.drawId,
      businessName: draw.businessName,
      name: draw.name,
      scheduledAt: draw.scheduledAt,
      entries: draw.entries,
    })),
  };
}

export function toSearchHit(dto: SearchHitDto): SearchHitView {
  return {
    kind: dto.kind,
    id: dto.refId,
    title: dto.title,
    snippet: dto.snippet,
    categoryKey: dto.categoryKey,
    business: { slug: dto.businessSlug, name: dto.businessName },
    distanceKm: dto.distanceKm,
    href: dto.path,
  };
}

export function toSuggestion(dto: SuggestionDto): SuggestionView {
  return { kind: dto.kind, title: dto.title, href: dto.path };
}

export function toMapPoint(dto: MapPointDto): MapPointView {
  return {
    id: dto.organizationId,
    slug: dto.slug,
    name: dto.displayName,
    primaryCategory: dto.primaryCategory,
    location: dto.location,
    isVerified: dto.isVerified,
    hasLiveOffers: dto.hasLiveOffers,
  };
}

/** Every file id a DTO tree references, so the caller can resolve them in one parallel pass. */
export function fileIdsOf(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) fileIdsOf(item, out);
  } else if (value !== null && typeof value === 'object') {
    for (const [key, field] of Object.entries(value)) {
      if (typeof field === 'string' && /FileId$/.test(key)) out.add(field);
      else if (Array.isArray(field) && /FileIds$/.test(key)) {
        for (const id of field) if (typeof id === 'string') out.add(id);
      } else fileIdsOf(field, out);
    }
  }
  return out;
}
