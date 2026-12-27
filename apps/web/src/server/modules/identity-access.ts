import {
  CompositeUserDataExporter,
  createIdentityAccessContributor,
  createIdentityAccessModule,
  SupabaseAuthAdminGateway,
  SupabaseAuthGateway,
  SupabaseDataExportJobRepository,
  SupabasePlatformAdminLookup,
  SupabaseSessionRegistry,
  SupabaseUserProfileRepository,
  type AuthGateway,
  type IdentityAccessModule,
} from '@pravah/identity-access';
import { type Platform } from '../platform';
import { workerOnlyExportFileStore } from './worker-only-export-file-store';
import { type RequestClients } from './types';

export interface IdentityAccessWiring {
  readonly module: IdentityAccessModule;
  /** The request's auth gateway; `src/server/session.ts` reads the current session through it. */
  readonly auth: AuthGateway;
}

/**
 * identity-access on the user client: the auth gateway reads the cookie session and confirms it
 * with the auth server (`verifySessionWithServer`), profiles/sessions/exports go through RLS.
 * Service client: only `authAdmin` (soft-deleting auth users when a deletion is finalised).
 */
export function wireIdentityAccess(
  clients: RequestClients,
  platform: Platform,
): IdentityAccessWiring {
  const auth = new SupabaseAuthGateway(clients.user.auth, {
    clock: platform.clock,
    totpIssuer: 'Pravah',
    verifySessionWithServer: true,
  });
  const profiles = new SupabaseUserProfileRepository(clients.user);
  const sessions = new SupabaseSessionRegistry(clients.user);
  const exportJobs = new SupabaseDataExportJobRepository(clients.user);
  const exporter = new CompositeUserDataExporter(platform.clock, [
    createIdentityAccessContributor({ profiles, sessions, exportJobs }),
  ]);
  const identityModule = createIdentityAccessModule({
    auth,
    authAdmin: new SupabaseAuthAdminGateway(clients.service.auth.admin),
    profiles,
    preferences: profiles,
    sessions,
    exportJobs,
    exporter,
    exportFiles: workerOnlyExportFileStore,
    platformAdmins: new SupabasePlatformAdminLookup(clients.user),
    ids: platform.ids,
  });
  return { module: identityModule, auth };
}
