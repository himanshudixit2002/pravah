import { useMemo } from 'react';
import { type AppContainer } from '@/lib/container';
import { type CatalogWiring } from '@/lib/modules/catalog';
import { type CustomersWiring } from '@/lib/modules/customers';
import { type InventoryWiring } from '@/lib/modules/inventory';
import { type NotificationsWiring } from '@/lib/modules/notifications';
import { type OrganizationsWiring } from '@/lib/modules/organizations';
import { type ReportingWiring } from '@/lib/modules/reporting';
import { useContainer } from '@/providers/ContainerProvider';
import { type AnnouncementsGateway } from './gateways/announcements';
import { type OrdersGateway } from './gateways/orders';
import { type RewardsGateway } from './gateways/rewards';
import { type SalesGateway } from './gateways/sales';

/**
 * Everything business mode calls, one typed surface per module. Screens read data only through
 * this hook (and the feature hooks built on it), so wiring a module changes this file alone.
 *
 * - organizations, catalog and notifications are wired in the container today.
 * - customers, inventory and reporting have wiring files (`src/lib/modules/`) waiting to be registered in
 *   the container (SHELL_REQUESTS.md). They are typed as optional container members, so they are
 *   used the moment the container carries them, with no change here.
 * - sales, rewards, orders-fulfillment and marketplace (announcements) export no public
 *   API yet: their gateways stay null until an adapter over each module's use cases replaces the
 *   null below. Screens show a "not connected in this build" notice for a null service.
 */
export interface BusinessServices {
  readonly organizations: OrganizationsWiring;
  readonly catalog: CatalogWiring;
  readonly notifications: NotificationsWiring;
  readonly customers: CustomersWiring | null;
  readonly inventory: InventoryWiring | null;
  readonly sales: SalesGateway | null;
  readonly rewards: RewardsGateway | null;
  readonly orders: OrdersGateway | null;
  readonly reporting: ReportingWiring | null;
  readonly announcements: AnnouncementsGateway | null;
}

/** Container members added by later wiring steps; absent at runtime until registered. */
interface LateWiredModules {
  readonly customers?: CustomersWiring;
  readonly inventory?: InventoryWiring;
  readonly reporting?: ReportingWiring;
}

export function businessServicesFrom(container: AppContainer): BusinessServices {
  const modules: AppContainer & LateWiredModules = container;
  return {
    organizations: container.organizations,
    catalog: container.catalog,
    notifications: container.notifications,
    customers: modules.customers ?? null,
    inventory: modules.inventory ?? null,
    sales: null,
    rewards: null,
    orders: null,
    reporting: modules.reporting ?? null,
    announcements: null,
  };
}

export function useBusinessServices(): BusinessServices {
  const container = useContainer();
  return useMemo(() => businessServicesFrom(container), [container]);
}
