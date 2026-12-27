import { createSupabaseInventory, type InventoryModule } from '@pravah/inventory';
import { type EntitlementService } from '@pravah/kernel';
import { type SupabaseClient } from '@supabase/supabase-js';
import { type Platform } from '../platform';

/**
 * inventory on the member's RLS client: stock, movements, transfers, batches and serials through
 * `inventory_*` SQL functions that check the stock permissions and append their own outbox events.
 * Plan features (`inventory.basic|full|advanced`) come from billing-plans. Credit-note returns are
 * restocked by sales synchronously (the module's default), and reservations for marketplace
 * orders stay with the worker (service role).
 */
export function wireInventory(
  client: SupabaseClient,
  platform: Platform,
  entitlements: EntitlementService,
): InventoryModule {
  return createSupabaseInventory({
    client,
    entitlements,
    ids: platform.ids,
    clock: platform.clock,
  }).module;
}
