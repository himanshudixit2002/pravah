import { type OrganizationId } from '@pravah/kernel';
import { type DirectoryEntry } from './directory-entry';
import { type GeoPoint } from './geo';
import { type LiveOffer } from './live-offer';
import { type PublicProduct } from './public-product';
import { MARKETPLACE_LIMITS, type DocumentKind } from './types';

/**
 * One entry of the search index (`search_documents`, ADR-0014): businesses, products and offers in
 * one ranked list. `slug` is the document's own path segment (business slug, product slug or
 * campaign id); `location` is the owning business's primary location, kept in step by the listing
 * refresh so distance filters work for every kind.
 */
export interface SearchDocument {
  readonly kind: DocumentKind;
  readonly refId: string;
  readonly organizationId: OrganizationId;
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly slug: string;
  readonly categoryKey: string | null;
  readonly location: GeoPoint | null;
  readonly updatedAt: Date;
}

function clip(text: string | null | undefined, max: number): string {
  return (text ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
}

function cleanTags(tags: readonly (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const tag of tags) {
    const value = (tag ?? '').trim().toLowerCase();
    if (value.length > 0 && !out.includes(value)) out.push(value);
  }
  return out.slice(0, MARKETPLACE_LIMITS.documentTagsMax);
}

export function businessDocument(
  entry: DirectoryEntry,
  story: string | null,
  at: Date,
): SearchDocument {
  return {
    kind: 'business',
    refId: entry.organizationId,
    organizationId: entry.organizationId,
    title: entry.displayName,
    body: clip(
      [entry.tagline, story].filter((s) => s).join(' '),
      MARKETPLACE_LIMITS.documentBodyMax,
    ),
    tags: cleanTags([...entry.categories, entry.city]),
    slug: entry.slug,
    categoryKey: entry.primaryCategory,
    location: entry.location,
    updatedAt: at,
  };
}

export function productDocument(
  product: PublicProduct,
  business: Pick<DirectoryEntry, 'location'> | null,
  at: Date,
): SearchDocument {
  return {
    kind: 'product',
    refId: product.productId,
    organizationId: product.organizationId,
    title: product.name,
    body: clip(product.description, MARKETPLACE_LIMITS.documentBodyMax),
    tags: cleanTags([...product.tags, product.categoryKey]),
    slug: product.slug,
    categoryKey: product.categoryKey,
    location: business?.location ?? null,
    updatedAt: at,
  };
}

export function offerDocument(
  offer: LiveOffer,
  business: Pick<DirectoryEntry, 'location' | 'primaryCategory'> | null,
  at: Date,
): SearchDocument {
  return {
    kind: 'offer',
    refId: offer.campaignId,
    organizationId: offer.organizationId,
    title: offer.title,
    body: clip(offer.summary, MARKETPLACE_LIMITS.documentBodyMax),
    tags: cleanTags([offer.type.replace(/[_-]+/g, ' ')]),
    slug: offer.campaignId,
    categoryKey: business?.primaryCategory ?? null,
    location: business?.location ?? null,
    updatedAt: at,
  };
}

/** App route of a document: `/b/<business>`, `/b/<business>/p/<product>`, `/b/<business>/offers/<id>`. */
export function documentPath(kind: DocumentKind, businessSlug: string, slug: string): string {
  switch (kind) {
    case 'business':
      return `/b/${businessSlug}`;
    case 'product':
      return `/b/${businessSlug}/p/${slug}`;
    case 'offer':
      return `/b/${businessSlug}/offers/${slug}`;
  }
}
