import 'server-only';
import { type AccountingModule } from '@pravah/accounting';
import { type AuditModule } from '@pravah/audit';
import { type BillingPlansModule } from '@pravah/billing-plans';
import { type CatalogModule } from '@pravah/catalog';
import { type CustomersModule } from '@pravah/customers';
import { type FilesModule } from '@pravah/files';
import { type InventoryModule } from '@pravah/inventory';
import { type NotificationsModule } from '@pravah/notifications';
import { type OrganizationsModule } from '@pravah/organizations';
import { type PlatformAdminModule } from '@pravah/platform-admin';
import { type ReportingModule } from '@pravah/reporting';
import { type TaxModule } from '@pravah/tax';
import { cache } from 'react';
import { env } from '@/env';
import {
  createSupabaseServerClient,
  getSupabaseAnonClient,
  getSupabaseServiceClient,
} from '@/lib/supabase/server';
import { wireAccounting } from './modules/accounting';
import { wireAudit } from './modules/audit';
import { wireBillingPlans } from './modules/billing-plans';
import { wireCatalog } from './modules/catalog';
import { wireCustomers } from './modules/customers';
import { wireFiles } from './modules/files';
import { wireIdentityAccess, type IdentityAccessWiring } from './modules/identity-access';
import { wireInventory } from './modules/inventory';
import {
  createMessagingAdapters,
  wireNotifications,
  type MessagingAdapters,
} from './modules/notifications';
import {
  wireOrganizations,
  type OrganizationSlugLookup,
  type PendingOrganizationRequests,
} from './modules/organizations';
import { wirePlatformAdmin } from './modules/platform-admin';
import { type OrganizationContextResolver } from './modules/report-files';
import { wireReporting } from './modules/reporting';
import { wireTax } from './modules/tax';
import { type RequestClients } from './modules/types';
import { getPlatform, type Platform } from './platform';

/**
 * The composition root (CONVENTIONS §10): the only place that knows which adapter backs which
 * port. Pages, Server Actions and Route Handlers ask for `getContainer()` and call use cases;
 * they never build Supabase queries themselves. Wiring status per module: README "Wiring status".
 */
export interface Container {
  readonly platform: Platform;
  readonly identity: IdentityAccessWiring;
  readonly organizations: OrganizationsModule;
  /** Pending verification and closure requests (read ports until organizations has queries). */
  readonly organizationRequests: PendingOrganizationRequests;
  readonly billing: BillingPlansModule;
  readonly notifications: NotificationsModule;
  readonly audit: AuditModule;
  readonly files: FilesModule;
  readonly catalog: CatalogModule;
  readonly customers: CustomersModule;
  readonly tax: TaxModule;
  readonly accounting: AccountingModule;
  readonly inventory: InventoryModule;
  readonly reporting: ReportingModule;
  readonly platformAdmin: PlatformAdminModule;
}

/**
 * Wires every implemented module around one request's clients. Pure: tests pass fakes.
 * `contextFor` gives adapters that act later on the member's behalf (report exports) the actor's
 * context in an organization.
 */
export function createContainer(
  clients: RequestClients,
  platform: Platform,
  messaging: MessagingAdapters,
  contextFor: OrganizationContextResolver,
): Container {
  const billing = wireBillingPlans(clients.user, platform);
  const files = wireFiles({ storageClient: clients.service, dbClient: clients.user }, platform);
  const organizations = wireOrganizations(clients.user, platform, billing.entitlements);
  return {
    platform,
    identity: wireIdentityAccess(clients, platform),
    organizations: organizations.module,
    organizationRequests: organizations.pendingRequests,
    billing,
    notifications: wireNotifications(clients.user, platform, messaging),
    audit: wireAudit(clients.user, platform),
    files,
    catalog: wireCatalog(clients.user, platform, billing.entitlements, files),
    customers: wireCustomers(clients, platform),
    tax: wireTax(clients.user, platform),
    accounting: wireAccounting(clients.user, platform, billing.entitlements),
    inventory: wireInventory(clients.user, platform, billing.entitlements),
    reporting: wireReporting(clients, platform, files, contextFor),
    platformAdmin: wirePlatformAdmin(clients, platform, billing, files),
  };
}

/** Lazily, so the container and the actor (which reads the container) do not import each other. */
const orgContextOfRequest: OrganizationContextResolver = async (organizationId) => {
  const { orgContextById } = await import('./org-context');
  return orgContextById(organizationId);
};

/**
 * The request's container, built once per request (`React.cache`) around the signed-in user's
 * cookie session. Only for request-time code: it reads cookies, so it can never run inside a
 * `'use cache'` scope (use `getPublicContainer` there).
 */
export const getContainer = cache(async (): Promise<Container> => {
  const platform = getPlatform();
  const clients: RequestClients = {
    user: await createSupabaseServerClient(),
    service: getSupabaseServiceClient(),
  };
  return createContainer(
    clients,
    platform,
    createMessagingAdapters(env, platform),
    orgContextOfRequest,
  );
});

/** What anonymous, cacheable pages may use: public reads only, rows through the anon client. */
export interface PublicContainer {
  readonly platform: Platform;
  readonly organizations: OrganizationsModule;
  /** Is a slug taken? For the sign-up and onboarding forms' live check. */
  readonly organizationSlugs: OrganizationSlugLookup;
  readonly billing: BillingPlansModule;
  /** Public, ready files only (`files_public_ref`); every row read is refused for visitors. */
  readonly files: FilesModule;
}

let publicContainer: PublicContainer | undefined;

/**
 * No cookies, no session: safe inside `'use cache'` functions (see `src/server/query.ts`). The anon
 * and service clients are stateless, so one instance serves every request.
 */
export function getPublicContainer(): PublicContainer {
  if (!publicContainer) {
    const platform = getPlatform();
    const anon = getSupabaseAnonClient();
    const billing = wireBillingPlans(anon, platform);
    const organizations = wireOrganizations(anon, platform, billing.entitlements);
    publicContainer = {
      platform,
      organizations: organizations.module,
      organizationSlugs: organizations.slugs,
      billing,
      files: wireFiles({ storageClient: getSupabaseServiceClient(), dbClient: anon }, platform),
    };
  }
  return publicContainer;
}
