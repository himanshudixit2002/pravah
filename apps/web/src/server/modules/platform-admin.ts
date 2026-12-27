import { type BillingPlansModule } from '@pravah/billing-plans';
import { type FilesModule } from '@pravah/files';
import { createSupabasePlatformAdmin, type PlatformAdminModule } from '@pravah/platform-admin';
import { type Platform } from '../platform';
import { type RequestClients } from './types';

/**
 * platform-admin on the admin's session client: every `admin_*` SQL function checks that the caller
 * is a platform admin and appends to `platform_admin_actions`. The service client backs only the
 * worker-side ports the module declares (risk-signal sink, blocklist lookup, job runs). Plan
 * changes go through billing-plans, verification documents are signed through files. No module
 * exports moderation handlers yet, so decisions on listings and campaigns arrive with them.
 */
export function wirePlatformAdmin(
  clients: RequestClients,
  platform: Platform,
  billing: BillingPlansModule,
  files: FilesModule,
): PlatformAdminModule {
  return createSupabasePlatformAdmin({
    client: clients.user,
    serviceClient: clients.service,
    billing,
    files,
    ids: platform.ids,
  }).module;
}
