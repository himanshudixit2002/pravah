import 'server-only';
import { createSupabaseInventory, type InventoryModule } from '@pravah/inventory';
import { cache } from 'react';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getContainer } from '@/server/container';

/**
 * The inventory module for this request, on the signed-in member's RLS client: every
 * `inventory_*` function re-checks `inventory.view` / `inventory.adjust` / `inventory.transfer`,
 * and the use cases gate the plan's inventory tiers through the container's `EntitlementService`.
 *
 * The composition root does not wire inventory yet (SHELL_REQUESTS.md, web-dashboard-catalog #1),
 * so it is built here from exactly the clients and platform adapters the container uses. Once
 * `Container.inventory` exists this returns it and no caller changes.
 */
export const getInventory = cache(async (): Promise<InventoryModule> => {
  const [container, client] = await Promise.all([getContainer(), createSupabaseServerClient()]);
  return createSupabaseInventory({
    client,
    entitlements: container.billing.entitlements,
    clock: container.platform.clock,
    ids: container.platform.ids,
  }).module;
});
