import 'server-only';
import { createSupabasePlatformAdmin, type PlatformAdminModule } from '@pravah/platform-admin';
import {
  GetPlatformAnalyticsQuery,
  SupabasePlatformReadModel,
  asClientLike,
} from '@pravah/reporting';
import { cache } from 'react';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getContainer } from '@/server/container';

/**
 * The platform-admin module for this request, on the signed-in admin's session client: every
 * `admin_*` SQL function checks `app.is_platform_admin()` again, and the use cases check the
 * actor first. Plans and usage come through the container's billing-plans module, documents
 * through its files module (signed URLs).
 *
 * The composition root does not wire platform-admin yet (README "Wiring status", item 16;
 * SHELL_REQUESTS.md, web-admin #1), so it is built here from the clients and adapters the
 * container uses. Once `Container.platformAdmin` exists this returns it and no caller changes.
 *
 * `serviceClient` is the session client on purpose: the console never uses the worker-side ports
 * (risk signal sink, blocklist lookup, job recording, the `CustomerMerged` repoint), which run in
 * the event worker with the service role. An accidental call from the web is then refused by the
 * database instead of bypassing RLS.
 */
export const getPlatformAdmin = cache(async (): Promise<PlatformAdminModule> => {
  const [container, client] = await Promise.all([getContainer(), createSupabaseServerClient()]);
  return createSupabasePlatformAdmin({
    client,
    serviceClient: client,
    billing: container.billing,
    files: container.files,
    ids: container.platform.ids,
  }).module;
});

/**
 * Reporting's platform analytics (MRR, active businesses, GMV, campaign volume, signups) for the
 * overview. Only this query is built: it needs nothing but the `reporting_platform_analytics`
 * read model, which admits platform admins on their session. Becomes
 * `(await getContainer()).reporting.queries.getPlatformAnalytics` once reporting is wired.
 */
export const getPlatformAnalyticsQuery = cache(async (): Promise<GetPlatformAnalyticsQuery> => {
  const client = await createSupabaseServerClient();
  return new GetPlatformAnalyticsQuery({
    platformAnalytics: new SupabasePlatformReadModel(asClientLike(client)),
  });
});
