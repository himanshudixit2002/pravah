import type { Route } from 'next';
import { dashboardBase } from '@/navigation/dashboard';

export type PurchasingSection = 'overview' | 'orders' | 'bills' | 'vendors' | 'expenses';

/** Links inside the purchasing surface, typed once as `Route`. */
export const purchasingRoutes: Readonly<Record<PurchasingSection, (orgSlug: string) => Route>> = {
  overview: (orgSlug) => `${dashboardBase(orgSlug)}/purchasing` as Route,
  orders: (orgSlug) => `${dashboardBase(orgSlug)}/purchasing/orders` as Route,
  bills: (orgSlug) => `${dashboardBase(orgSlug)}/purchasing/bills` as Route,
  vendors: (orgSlug) => `${dashboardBase(orgSlug)}/purchasing/vendors` as Route,
  expenses: (orgSlug) => `${dashboardBase(orgSlug)}/purchasing/expenses` as Route,
};
