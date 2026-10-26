import { type Money } from '@pravah/kernel';
import { type ThemePreset } from './types';

export const OG_IMAGE_KINDS = ['storefront', 'product', 'offer'] as const;
export type OgImageKind = (typeof OG_IMAGE_KINDS)[number];

/** Small facts drawn on a share image. */
export type OgBadge =
  | { readonly kind: 'verified' }
  | { readonly kind: 'rating'; readonly average: string; readonly count: number }
  | { readonly kind: 'price'; readonly price: string; readonly mrp: string | null }
  | { readonly kind: 'ends'; readonly endsAt: string }
  | { readonly kind: 'offers' };

/**
 * Everything the web's `/api/og` route needs to draw a dynamic Open Graph image; no layout here,
 * only data. Image URLs are absolute (resolved through the files module).
 */
export interface OgImageData {
  readonly kind: OgImageKind;
  readonly title: string;
  readonly subtitle: string | null;
  readonly imageUrl: string | null;
  readonly logoUrl: string | null;
  readonly themePreset: ThemePreset;
  readonly brandColor: string | null;
  readonly badges: readonly OgBadge[];
}

/** Share titles stay on one or two lines of the 1200 × 630 card. */
export const OG_TITLE_MAX = 80;
export const OG_SUBTITLE_MAX = 140;

function clamp(text: string, max: number): string {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

export interface OgBusiness {
  readonly displayName: string;
  readonly tagline: string | null;
  readonly city: string | null;
  readonly isVerified: boolean;
  readonly ratingAverage: number;
  readonly ratingCount: number;
  readonly hasLiveOffers: boolean;
  readonly themePreset: ThemePreset;
  readonly brandColor: string | null;
}

function ratingBadge(average: number, count: number): OgBadge | null {
  return count > 0 ? { kind: 'rating', average: average.toFixed(1), count } : null;
}

export function storefrontOgImage(
  business: OgBusiness,
  urls: { readonly imageUrl: string | null; readonly logoUrl: string | null },
): OgImageData {
  const badges: OgBadge[] = [];
  if (business.isVerified) badges.push({ kind: 'verified' });
  const rating = ratingBadge(business.ratingAverage, business.ratingCount);
  if (rating) badges.push(rating);
  if (business.hasLiveOffers) badges.push({ kind: 'offers' });
  const subtitle = business.tagline ?? business.city;
  return {
    kind: 'storefront',
    title: clamp(business.displayName, OG_TITLE_MAX),
    subtitle: subtitle === null ? null : clamp(subtitle, OG_SUBTITLE_MAX),
    imageUrl: urls.imageUrl,
    logoUrl: urls.logoUrl,
    themePreset: business.themePreset,
    brandColor: business.brandColor,
    badges,
  };
}

export function productOgImage(
  business: OgBusiness,
  product: {
    readonly name: string;
    readonly price: Money;
    readonly mrp: Money | null;
    readonly ratingAverage: number;
    readonly ratingCount: number;
  },
  urls: { readonly imageUrl: string | null; readonly logoUrl: string | null },
): OgImageData {
  const strikeThrough = product.mrp?.greaterThan(product.price) ? product.mrp : null;
  const badges: OgBadge[] = [
    {
      kind: 'price',
      price: product.price.format({ trimZeroFraction: true }),
      mrp: strikeThrough === null ? null : strikeThrough.format({ trimZeroFraction: true }),
    },
  ];
  const rating = ratingBadge(product.ratingAverage, product.ratingCount);
  if (rating) badges.push(rating);
  return {
    kind: 'product',
    title: clamp(product.name, OG_TITLE_MAX),
    subtitle: clamp(business.displayName, OG_SUBTITLE_MAX),
    imageUrl: urls.imageUrl,
    logoUrl: urls.logoUrl,
    themePreset: business.themePreset,
    brandColor: business.brandColor,
    badges,
  };
}

export function offerOgImage(
  business: OgBusiness,
  offer: { readonly title: string; readonly summary: string | null; readonly endsAt: Date | null },
  urls: { readonly imageUrl: string | null; readonly logoUrl: string | null },
): OgImageData {
  return {
    kind: 'offer',
    title: clamp(offer.title, OG_TITLE_MAX),
    subtitle: clamp(offer.summary ?? business.displayName, OG_SUBTITLE_MAX),
    imageUrl: urls.imageUrl,
    logoUrl: urls.logoUrl,
    themePreset: business.themePreset,
    brandColor: business.brandColor,
    badges: offer.endsAt === null ? [] : [{ kind: 'ends', endsAt: offer.endsAt.toISOString() }],
  };
}
