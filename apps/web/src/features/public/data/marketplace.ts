import 'server-only';
import { createSupabaseCatalog } from '@pravah/catalog';
import { asSupabaseLike, SupabaseCustomerRepository } from '@pravah/customers';
import { createActorContext, type ActorContext } from '@pravah/kernel';
import {
  CatalogPublishedProductSource,
  CustomersNameLookup,
  FilesPublicUrls,
  createSupabaseMarketplace,
  type MarketplaceDeps,
  type MarketplaceModule,
} from '@pravah/marketplace';
import { type SupabaseClient } from '@supabase/supabase-js';
import { cache } from 'react';
import { env } from '@/env';
import { createSupabaseServerClient, getSupabaseAnonClient } from '@/lib/supabase/server';
import { getPublicContainer, type PublicContainer } from '@/server/container';

/**
 * The marketplace module for the public pages, composed the way `docs/modules/marketplace.md`
 * ("Composition") prescribes, on the pieces the shell's public container already wires (platform,
 * billing entitlements, files). The shell has not added `marketplace` to `getPublicContainer()` /
 * `getContainer()` yet (README "Wiring status"; requested in `SHELL_REQUESTS.md`, web-public 1):
 * once it does, `getPublicMarketplace()` becomes `getPublicContainer().marketplace` and
 * `getRequestMarketplace()` `(await getContainer()).marketplace`; nothing else changes.
 */
export interface MarketplaceWiring {
  readonly module: MarketplaceModule;
  readonly deps: MarketplaceDeps;
}

function compose(client: SupabaseClient, container: PublicContainer): MarketplaceWiring {
  const { platform, billing, files } = container;
  // Catalog's and customers' repositories only feed the marketplace's event handlers (the worker
  // runs those); public reads never touch them, and RLS keeps them empty for anon visitors anyway.
  const catalog = createSupabaseCatalog({ client, ids: platform.ids, entitlements: billing.entitlements });
  return createSupabaseMarketplace({
    client,
    entitlements: billing.entitlements,
    productSource: new CatalogPublishedProductSource(
      catalog.deps.products,
      catalog.deps.categories,
      catalog.deps.collections,
      () => platform.clock.now(),
    ),
    customerNames: new CustomersNameLookup(new SupabaseCustomerRepository(asSupabaseLike(client))),
    files: new FilesPublicUrls(files.deps.repository, files.deps.storage),
    clock: platform.clock,
    ids: platform.ids,
    config: { siteUrl: env.NEXT_PUBLIC_APP_URL },
  });
}

let publicWiring: MarketplaceWiring | undefined;

/** Anonymous reads: the anon client (public read models and `security definer` functions only). */
export function getPublicMarketplace(): MarketplaceWiring {
  publicWiring ??= compose(getSupabaseAnonClient(), getPublicContainer());
  return publicWiring;
}

/** The anonymous visitor's context for public queries (no actor, the platform clock). */
export function anonymousContext(): ActorContext {
  const { platform } = getPublicContainer();
  return createActorContext({ clock: platform.clock, logger: platform.logger });
}

/**
 * The signed-in visitor's own marketplace actions (follow, recent searches, personal home), on
 * their cookie session so RLS scopes every row to them. Once per request.
 */
export const getRequestMarketplace = cache(async (): Promise<MarketplaceWiring> => {
  return compose(await createSupabaseServerClient(), getPublicContainer());
});
