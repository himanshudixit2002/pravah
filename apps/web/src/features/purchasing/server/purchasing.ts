import 'server-only';
import { createSupabasePurchasing, type PurchasingModule } from '@pravah/purchasing';
import { cache } from 'react';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getContainer } from '@/server/container';

/**
 * The purchasing module for this request, on the signed-in member's RLS client: every
 * `purchasing_*` function re-checks `purchase.manage` / `expense.manage`, and the use cases gate
 * plan features through the container's `EntitlementService`.
 *
 * The composition root does not wire purchasing yet (SHELL_REQUESTS.md, web-dashboard-catalog #1),
 * so it is built here from exactly the clients and platform adapters the container uses. Once
 * `Container.purchasing` exists this returns it and no caller changes.
 */
export const getPurchasing = cache(async (): Promise<PurchasingModule> => {
  const [container, client] = await Promise.all([getContainer(), createSupabaseServerClient()]);
  return createSupabasePurchasing({
    client,
    entitlements: container.billing.entitlements,
    ids: container.platform.ids,
  }).module;
});
