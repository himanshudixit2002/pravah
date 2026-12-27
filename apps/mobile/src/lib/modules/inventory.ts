import { createSupabaseInventory, type InventoryModule } from '@pravah/inventory';
import { type Clock, type EntitlementService, type IdGenerator } from '@pravah/kernel';
import { type SupabaseClient } from '@supabase/supabase-js';

/**
 * inventory for business mode: stock per location, the low-stock list and adjustments with a
 * reason at the shelf. Every write is a SQL function that checks `inventory.adjust` and appends its
 * events, so the module's default no-op publisher is the right one; reads run under the member's
 * RLS session (branch-scoped members see their branches). The event handlers the module also
 * returns belong to the worker and are never registered on the device.
 */
export type InventoryWiring = InventoryModule;

export function wireSupabaseInventory(options: {
  readonly client: SupabaseClient;
  readonly entitlements: EntitlementService;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}): InventoryWiring {
  return createSupabaseInventory({
    client: options.client,
    entitlements: options.entitlements,
    ids: options.ids,
    clock: options.clock,
  }).module;
}
