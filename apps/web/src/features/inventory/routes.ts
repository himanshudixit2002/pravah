import type { Route } from 'next';
import { dashboardBase } from '@/navigation/dashboard';

export type InventorySection = 'stock' | 'movements' | 'transfers' | 'batches' | 'valuation';

/** Links inside the inventory surface, typed once as `Route`. */
export const inventoryRoutes: Readonly<Record<InventorySection, (orgSlug: string) => Route>> = {
  stock: (orgSlug) => `${dashboardBase(orgSlug)}/inventory` as Route,
  movements: (orgSlug) => `${dashboardBase(orgSlug)}/inventory/movements` as Route,
  transfers: (orgSlug) => `${dashboardBase(orgSlug)}/inventory/transfers` as Route,
  batches: (orgSlug) => `${dashboardBase(orgSlug)}/inventory/batches` as Route,
  valuation: (orgSlug) => `${dashboardBase(orgSlug)}/inventory/valuation` as Route,
};
