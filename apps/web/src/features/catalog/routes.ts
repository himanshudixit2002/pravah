import type { Route } from 'next';
import { dashboardBase } from '@/navigation/dashboard';

/**
 * Links inside the catalog surface. Paths with an organization slug are not literals, so they are
 * typed as `Route` here once instead of casting at every `<Link>`.
 */
export const catalogRoutes = {
  products: (orgSlug: string) => `${dashboardBase(orgSlug)}/products` as Route,
  newProduct: (orgSlug: string) => `${dashboardBase(orgSlug)}/products/new` as Route,
  product: (orgSlug: string, productId: string) =>
    `${dashboardBase(orgSlug)}/products/${encodeURIComponent(productId)}` as Route,
  importProducts: (orgSlug: string) => `${dashboardBase(orgSlug)}/products/import` as Route,
  categories: (orgSlug: string) => `${dashboardBase(orgSlug)}/categories` as Route,
  collections: (orgSlug: string) => `${dashboardBase(orgSlug)}/collections` as Route,
  billing: (orgSlug: string) => `${dashboardBase(orgSlug)}/billing` as Route,
} as const;
