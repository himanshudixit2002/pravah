import 'server-only';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { loadBusinessProfile, loadStorefront } from '../data/queries';
import { storefrontModel, type StorefrontPageModel } from './storefront-model';

const SLUG = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;

/**
 * The storefront page model for a slug, shared by `generateMetadata` and the page (`React.cache`):
 * 404 for malformed or unknown slugs, inactive businesses, and storefronts the marketplace says are
 * not published.
 */
export const loadStorefrontPage = cache(async (slug: string): Promise<StorefrontPageModel> => {
  if (!SLUG.test(slug)) notFound();
  const [profile, showcase] = await Promise.all([loadBusinessProfile(slug), loadStorefront(slug)]);
  if (!profile) notFound();
  if (showcase.status === 'ready') {
    if (!showcase.value) notFound();
    return storefrontModel(profile, { status: 'ready', value: showcase.value });
  }
  return storefrontModel(profile, showcase);
});
