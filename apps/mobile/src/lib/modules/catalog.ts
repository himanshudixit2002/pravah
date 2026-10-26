import { createSupabaseCatalog, type CatalogModule } from '@pravah/catalog';
import { type EntitlementService, type IdGenerator } from '@pravah/kernel';
import { type SupabaseClient } from '@supabase/supabase-js';

/**
 * catalog for business mode: barcode and SKU lookup at the counter today, product search and
 * editing for the business screens. Reads need `product.view` and run under the member's RLS
 * session; product limits come from billing-plans' entitlement service.
 */
export type CatalogWiring = CatalogModule;

export function wireSupabaseCatalog(options: {
  readonly client: SupabaseClient;
  readonly ids: IdGenerator;
  readonly entitlements: EntitlementService;
}): CatalogWiring {
  return createSupabaseCatalog({
    client: options.client,
    ids: options.ids,
    entitlements: options.entitlements,
  });
}
