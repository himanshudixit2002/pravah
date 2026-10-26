import { type Money } from '@pravah/kernel';
import { type GeoPoint } from './geo';
import { type WeeklyHours } from './opening-hours';
import { WEEKDAYS, type Weekday } from './types';

/** JSON values a JSON-LD document holds. */
export type JsonLdValue = string | number | boolean | JsonLdObject | readonly JsonLdValue[];
export interface JsonLdObject {
  readonly [key: string]: JsonLdValue;
}

export const SCHEMA_CONTEXT = 'https://schema.org';

type Draft = Record<string, JsonLdValue | null | undefined>;

/** Drops `null`, `undefined`, empty strings and empty arrays so documents carry only real facts. */
function compact(draft: Draft): JsonLdObject {
  const out: Record<string, JsonLdValue> = {};
  for (const [key, value] of Object.entries(draft)) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'string' && value.trim().length === 0) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
}

/** Joins a site origin and an app path into the absolute URL search engines require. */
export function absoluteUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

const DAY_NAMES: Readonly<Record<Weekday, string>> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

/** schema.org subtype per platform category; unknown categories stay `LocalBusiness`. */
const BUSINESS_TYPES: Readonly<Record<string, string>> = {
  retail: 'Store',
  grocery: 'GroceryStore',
  fashion: 'ClothingStore',
  electronics: 'ElectronicsStore',
  pharmacy: 'Pharmacy',
  food_beverage: 'FoodEstablishment',
  cafe: 'CafeOrCoffeeShop',
  restaurant: 'Restaurant',
  bakery: 'Bakery',
  sweets: 'FoodEstablishment',
  salon_spa: 'BeautySalon',
  fitness: 'ExerciseGym',
};

export function businessTypeFor(categoryKey: string | null | undefined): string {
  return (categoryKey ? BUSINESS_TYPES[categoryKey] : undefined) ?? 'LocalBusiness';
}

/** One specification per range; `24:00` is written `23:59`, overnight ranges keep `closes < opens`. */
export function openingHoursSpecification(hours: WeeklyHours): JsonLdObject[] {
  return WEEKDAYS.flatMap((day) =>
    (hours[day] ?? []).map((range) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: `${SCHEMA_CONTEXT}/${DAY_NAMES[day]}`,
      opens: range.open,
      closes: range.close === '24:00' ? '23:59' : range.close,
    })),
  );
}

export interface RatingSummary {
  readonly average: number;
  readonly count: number;
}

function aggregateRating(rating: RatingSummary | null | undefined): JsonLdObject | null {
  if (!rating || rating.count <= 0) return null;
  return {
    '@type': 'AggregateRating',
    ratingValue: rating.average,
    reviewCount: rating.count,
    bestRating: 5,
    worstRating: 1,
  };
}

export interface PostalAddressInput {
  readonly streetAddress: string | null;
  readonly addressLocality: string | null;
  readonly addressRegion: string | null;
  readonly postalCode: string | null;
  readonly addressCountry: string;
}

export interface LocalBusinessInput {
  readonly name: string;
  readonly url: string;
  readonly description?: string | null | undefined;
  readonly logoUrl?: string | null | undefined;
  readonly imageUrls?: readonly string[] | undefined;
  readonly telephone?: string | null | undefined;
  readonly email?: string | null | undefined;
  readonly address?: PostalAddressInput | null | undefined;
  readonly geo?: GeoPoint | null | undefined;
  readonly openingHours?: WeeklyHours | undefined;
  readonly rating?: RatingSummary | null | undefined;
  readonly sameAs?: readonly string[] | undefined;
  readonly categoryKey?: string | null | undefined;
}

export function localBusinessJsonLd(input: LocalBusinessInput): JsonLdObject {
  return compact({
    '@context': SCHEMA_CONTEXT,
    '@type': businessTypeFor(input.categoryKey),
    '@id': `${input.url}#business`,
    name: input.name,
    url: input.url,
    description: input.description,
    logo: input.logoUrl,
    image: [...(input.imageUrls ?? [])],
    telephone: input.telephone,
    email: input.email,
    address: input.address ? compact({ '@type': 'PostalAddress', ...input.address }) : null,
    geo: input.geo
      ? { '@type': 'GeoCoordinates', latitude: input.geo.latitude, longitude: input.geo.longitude }
      : null,
    openingHoursSpecification: openingHoursSpecification(input.openingHours ?? {}),
    aggregateRating: aggregateRating(input.rating),
    sameAs: [...(input.sameAs ?? [])],
  });
}

export const OFFER_AVAILABILITY = [
  'InStock',
  'OutOfStock',
  'PreOrder',
  'LimitedAvailability',
] as const;
export type OfferAvailability = (typeof OFFER_AVAILABILITY)[number];

export interface OfferInput {
  readonly url: string;
  /** Promotions (campaigns) have no price; product offers do. */
  readonly price?: Money | null | undefined;
  readonly availability?: OfferAvailability | undefined;
  readonly name?: string | null | undefined;
  readonly description?: string | null | undefined;
  readonly validFrom?: Date | null | undefined;
  readonly validThrough?: Date | null | undefined;
  readonly seller?: { readonly name: string; readonly url: string } | null | undefined;
}

export function offerJsonLd(input: OfferInput, withContext = true): JsonLdObject {
  return compact({
    '@context': withContext ? SCHEMA_CONTEXT : null,
    '@type': 'Offer',
    url: input.url,
    name: input.name,
    description: input.description,
    price: input.price ? input.price.toMajorString() : null,
    priceCurrency: input.price ? input.price.currency.code : null,
    availability: `${SCHEMA_CONTEXT}/${input.availability ?? 'InStock'}`,
    validFrom: input.validFrom?.toISOString(),
    priceValidUntil: input.validThrough ? input.validThrough.toISOString().slice(0, 10) : null,
    seller: input.seller
      ? { '@type': 'Organization', name: input.seller.name, url: input.seller.url }
      : null,
  });
}

export interface ProductInput {
  readonly name: string;
  readonly url: string;
  readonly description?: string | null | undefined;
  readonly imageUrls?: readonly string[] | undefined;
  readonly sku?: string | null | undefined;
  readonly brandName?: string | null | undefined;
  readonly category?: string | null | undefined;
  readonly offer: OfferInput;
  readonly rating?: RatingSummary | null | undefined;
}

export function productJsonLd(input: ProductInput): JsonLdObject {
  return compact({
    '@context': SCHEMA_CONTEXT,
    '@type': 'Product',
    name: input.name,
    url: input.url,
    description: input.description,
    image: [...(input.imageUrls ?? [])],
    sku: input.sku,
    category: input.category,
    brand: input.brandName ? { '@type': 'Brand', name: input.brandName } : null,
    offers: offerJsonLd(input.offer, false),
    aggregateRating: aggregateRating(input.rating),
  });
}

export interface ReviewInput {
  /** Already masked ("Priya M."): reviews never publish full names. */
  readonly authorName: string;
  readonly rating: number;
  readonly title?: string | null | undefined;
  readonly body?: string | null | undefined;
  readonly datePublished: Date;
  readonly itemReviewed: { readonly type: 'LocalBusiness' | 'Product'; readonly name: string };
}

export function reviewJsonLd(input: ReviewInput): JsonLdObject {
  return compact({
    '@context': SCHEMA_CONTEXT,
    '@type': 'Review',
    author: { '@type': 'Person', name: input.authorName },
    reviewRating: {
      '@type': 'Rating',
      ratingValue: Math.min(5, Math.max(1, Math.round(input.rating))),
      bestRating: 5,
      worstRating: 1,
    },
    name: input.title,
    reviewBody: input.body,
    datePublished: input.datePublished.toISOString().slice(0, 10),
    itemReviewed: { '@type': input.itemReviewed.type, name: input.itemReviewed.name },
  });
}

export interface BreadcrumbItem {
  readonly name: string;
  readonly url: string;
}

export function breadcrumbListJsonLd(items: readonly BreadcrumbItem[]): JsonLdObject {
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

/**
 * Serialises for `<script type="application/ld+json">`: `<`, `>`, `&` and the JavaScript line
 * separators are escaped so user text can never close the script element.
 */
export function serializeJsonLd(value: JsonLdObject | readonly JsonLdObject[]): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
