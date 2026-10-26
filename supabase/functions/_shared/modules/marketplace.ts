import {
  SupabaseCategoryRepository,
  SupabaseCollectionRepository,
  SupabaseProductRepository,
} from '@pravah/catalog';
import { SupabaseCustomerRepository, asSupabaseLike } from '@pravah/customers';
import { createSupabaseFiles } from '@pravah/files';
import {
  CatalogPublishedProductSource,
  CustomersNameLookup,
  FilesPublicUrls,
  createSupabaseMarketplace,
  type MarketplaceModule,
} from '@pravah/marketplace';
import { withLimit } from '../jobs';
import { createWorkerBilling } from './billing-plans';
import { type ModuleRegistration, type WorkerServices } from './types';

/**
 * marketplace on the service role, with its facts from catalog (published products), customers
 * (winner names) and files (public URLs) read through the same client. Wallet and upcoming-draw
 * sections keep the module's empty defaults until rewards and engagement exist.
 */
export function createWorkerMarketplace(services: WorkerServices): MarketplaceModule {
  const { supabase, platform } = services;
  const files = createSupabaseFiles({
    storageClient: supabase,
    dbClient: supabase,
    ids: platform.ids,
    clock: platform.clock,
  });
  return createSupabaseMarketplace({
    client: supabase,
    entitlements: createWorkerBilling(services).entitlements,
    productSource: new CatalogPublishedProductSource(
      new SupabaseProductRepository(supabase),
      new SupabaseCategoryRepository(supabase),
      new SupabaseCollectionRepository(supabase),
      () => platform.clock.now(),
    ),
    customerNames: new CustomersNameLookup(
      new SupabaseCustomerRepository(asSupabaseLike(supabase)),
    ),
    files: new FilesPublicUrls(files.deps.repository, files.deps.storage),
    clock: platform.clock,
    ids: platform.ids,
  }).module;
}

/**
 * Handlers: the 17 `marketplace.*` subscribers keep the directory, public products, live offers,
 * the winners ticker and ratings exact, and fold merged customers (ADR-0075). Jobs: due announcements
 * every minute and stale listings every 15 minutes. Its follower and segment lookups also give
 * notifications the audience of each announcement (`notifications.ts`).
 */
export const marketplaceRegistration: ModuleRegistration = {
  module: 'marketplace',
  handlers: (services) => createWorkerMarketplace(services).handlers,
  jobs: (services) => [
    {
      name: 'announcement_publish',
      module: 'marketplace',
      schedule: '* * * * *',
      description:
        'Publish the scheduled announcements that are due, each in its own transaction; a refusal is retried next run.',
      run: (input, ctx) =>
        createWorkerMarketplace(services).useCases.publishDueAnnouncements.execute(
          withLimit(input),
          ctx,
        ),
    },
    {
      name: 'listing_refresh',
      module: 'marketplace',
      schedule: '*/15 * * * *',
      description:
        'Rebuild the directory cards whose sources changed after they were last refreshed.',
      run: (input, ctx) =>
        createWorkerMarketplace(services).useCases.refreshStaleListings.execute(
          withLimit(input),
          ctx,
        ),
    },
  ],
};
