import { type CategoryNode } from './category-taxonomy';
import { documentPath } from './search-document';

export const SITEMAP_SECTIONS = [
  'static',
  'categories',
  'businesses',
  'products',
  'offers',
] as const;
export type SitemapSection = (typeof SITEMAP_SECTIONS)[number];

export const CHANGE_FREQUENCIES = ['hourly', 'daily', 'weekly', 'monthly'] as const;
export type ChangeFrequency = (typeof CHANGE_FREQUENCIES)[number];

/** One `<url>` of the sitemap; `path` is an app route the web turns into an absolute URL. */
export interface SitemapEntry {
  readonly path: string;
  readonly lastModified: Date | null;
  readonly changeFrequency: ChangeFrequency;
  /** 0.0 to 1.0 */
  readonly priority: number;
}

/** Public routes that exist without data (the web-public brief's page list). */
export function staticSitemapEntries(): SitemapEntry[] {
  return [
    { path: '/', lastModified: null, changeFrequency: 'hourly', priority: 1 },
    { path: '/businesses', lastModified: null, changeFrequency: 'hourly', priority: 0.9 },
    { path: '/winners', lastModified: null, changeFrequency: 'hourly', priority: 0.6 },
    { path: '/pricing', lastModified: null, changeFrequency: 'monthly', priority: 0.5 },
  ];
}

export function categorySitemapEntries(nodes: readonly CategoryNode[]): SitemapEntry[] {
  return nodes.map((node) => ({
    path: `/c/${node.key}`,
    lastModified: null,
    changeFrequency: 'daily',
    priority: node.parentKey === null ? 0.8 : 0.7,
  }));
}

/** A storefront and its winners wall. */
export function businessSitemapEntries(slug: string, updatedAt: Date): SitemapEntry[] {
  return [
    {
      path: documentPath('business', slug, slug),
      lastModified: updatedAt,
      changeFrequency: 'daily',
      priority: 0.8,
    },
    {
      path: `/b/${slug}/winners`,
      lastModified: updatedAt,
      changeFrequency: 'weekly',
      priority: 0.4,
    },
  ];
}

export function productSitemapEntry(
  businessSlug: string,
  productSlug: string,
  updatedAt: Date,
): SitemapEntry {
  return {
    path: documentPath('product', businessSlug, productSlug),
    lastModified: updatedAt,
    changeFrequency: 'weekly',
    priority: 0.6,
  };
}

export function offerSitemapEntry(
  businessSlug: string,
  campaignId: string,
  updatedAt: Date,
): SitemapEntry {
  return {
    path: documentPath('offer', businessSlug, campaignId),
    lastModified: updatedAt,
    changeFrequency: 'daily',
    priority: 0.7,
  };
}
