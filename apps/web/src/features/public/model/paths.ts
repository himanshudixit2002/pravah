/**
 * URLs of the public marketplace pages, in one place so links, canonical URLs, sitemaps and share
 * payloads agree. Slugs and ids are URL-encoded; the marketplace module produces the same paths for
 * its search documents and sitemap entries.
 */
const encode = encodeURIComponent;

export const PUBLIC_PATHS = {
  home: '/',
  businesses: '/businesses',
  search: '/search',
  winners: '/winners',
  claim: '/claim',
  pricing: '/pricing',
} as const;

export function businessPath(slug: string): string {
  return `/b/${encode(slug)}`;
}

export function productPath(slug: string, productSlug: string): string {
  return `${businessPath(slug)}/p/${encode(productSlug)}`;
}

export function offerPath(slug: string, campaignId: string): string {
  return `${businessPath(slug)}/offers/${encode(campaignId)}`;
}

export function businessWinnersPath(slug: string): string {
  return `${businessPath(slug)}/winners`;
}

export function categoryPath(categoryKey: string): string {
  return `/c/${encode(categoryKey)}`;
}

export function drawPath(drawId: string): string {
  return `/draws/${encode(drawId)}`;
}

export function drawVerifyPath(drawId: string): string {
  return `${drawPath(drawId)}/verify`;
}

export function searchPath(query: string): string {
  const trimmed = query.trim();
  return trimmed ? `${PUBLIC_PATHS.search}?${new URLSearchParams({ q: trimmed }).toString()}` : PUBLIC_PATHS.search;
}

/** Joins the site origin and an app path into the absolute URL canonical tags and shares need. */
export function absoluteUrl(origin: string, path: string): string {
  return new URL(path, origin.endsWith('/') ? origin : `${origin}/`).toString();
}
