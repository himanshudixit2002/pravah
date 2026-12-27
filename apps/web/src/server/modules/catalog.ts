import { createSupabaseCatalog, type CatalogModule } from '@pravah/catalog';
import { type FilesModule } from '@pravah/files';
import { type EntitlementService } from '@pravah/kernel';
import { type SupabaseClient } from '@supabase/supabase-js';
import { type Platform } from '../platform';
import { FilesBackedFileLookup } from './catalog-file-lookup';

/**
 * catalog on the member's RLS client (reads need `product.view`, writes the catalog permissions,
 * the `products` limit and the showcase feature come from billing-plans). Media ids are validated
 * against the files module so a product can only show files its organization uploaded.
 */
export function wireCatalog(
  client: SupabaseClient,
  platform: Platform,
  entitlements: EntitlementService,
  files: FilesModule,
): CatalogModule {
  return createSupabaseCatalog({
    client,
    ids: platform.ids,
    entitlements,
    files: new FilesBackedFileLookup(files.deps.repository),
  });
}
