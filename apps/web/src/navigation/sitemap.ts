/**
 * Public pages listed in `/sitemap.xml`, as paths. Only pages that exist and are meant to be
 * indexed belong here (the "coming in this build" placeholders are `noindex`). The marketplace
 * surface adds its pages, and storefront, product and campaign URLs come from the marketplace
 * module's sitemap entries once it is wired (README "Wiring status").
 */
export interface SitemapRoute {
  readonly path: string;
  readonly changeFrequency: 'daily' | 'weekly' | 'monthly';
  readonly priority: number;
}

export const SITEMAP_ROUTES: readonly SitemapRoute[] = [
  { path: '/', changeFrequency: 'daily', priority: 1 },
];

/** Never indexed: signed-in areas, APIs, auth plumbing and the design playground. */
export const ROBOTS_DISALLOW: readonly string[] = [
  '/account',
  '/app',
  '/accountant',
  '/admin',
  '/api/',
  '/auth/',
  '/design',
  '/sign-in',
  '/sign-up',
  '/onboarding',
];
