import { InMemoryEventBus, type EventPublisher } from '@pravah/events';
import { SequentialIdGenerator, systemClock, type Clock, type IdGenerator } from '@pravah/kernel';
import { createIdentityAccessModule, type IdentityAccessModule } from '../application/module';
import {
  CompositeUserDataExporter,
  createIdentityAccessContributor,
} from '../application/user-data-exporter';
import { InMemoryDataExportJobRepository } from './in-memory/in-memory-data-export-job-repository';
import { InMemoryExportFileStore } from './in-memory/in-memory-export-file-store';
import { InMemoryPlatformAdminLookup } from './in-memory/in-memory-platform-admin-lookup';
import { InMemorySessionRegistry } from './in-memory/in-memory-session-registry';
import { InMemorySessionStorage } from './in-memory/in-memory-session-storage';
import { InMemoryUserProfileRepository } from './in-memory/in-memory-user-profile-repository';
import { MockAuthAdminGateway } from './in-memory/mock-auth-admin-gateway';
import { MockAuthGateway } from './in-memory/mock-auth-gateway';

export interface InMemoryIdentityAccessOptions {
  readonly clock?: Clock | undefined;
  readonly ids?: IdGenerator | undefined;
  /** Defaults to a fresh `InMemoryEventBus`, exposed as `bus` when created here. */
  readonly publisher?: EventPublisher | undefined;
  readonly requireConfirmation?: boolean | undefined;
}

export interface InMemoryIdentityAccess {
  readonly module: IdentityAccessModule;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  /** Receives every event unless a `publisher` was supplied, in which case it stays empty. */
  readonly bus: InMemoryEventBus;
  readonly auth: MockAuthGateway;
  readonly authAdmin: MockAuthAdminGateway;
  readonly profiles: InMemoryUserProfileRepository;
  readonly sessions: InMemorySessionRegistry;
  readonly exportJobs: InMemoryDataExportJobRepository;
  readonly exporter: CompositeUserDataExporter;
  readonly exportFiles: InMemoryExportFileStore;
  readonly platformAdmins: InMemoryPlatformAdminLookup;
  readonly sessionStorage: InMemorySessionStorage;
}

/**
 * The whole module on fakes: tests, demos and other modules' test suites use this. The mock auth
 * gateway feeds the profile store the way the `auth.users` triggers do in Postgres.
 */
export function createInMemoryIdentityAccess(
  options: InMemoryIdentityAccessOptions = {},
): InMemoryIdentityAccess {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new SequentialIdGenerator();
  const bus = new InMemoryEventBus();
  const publisher = options.publisher ?? bus;
  const sessions = new InMemorySessionRegistry({ clock, ids, publisher });
  const profiles = new InMemoryUserProfileRepository({ clock, ids, publisher, sessions });
  const auth = new MockAuthGateway({
    clock,
    ids,
    requireConfirmation: options.requireConfirmation,
    onUserChanged: (user) => profiles.syncFromAuthUser(user),
  });
  const authAdmin = new MockAuthAdminGateway(auth);
  const exportJobs = new InMemoryDataExportJobRepository();
  const exporter = new CompositeUserDataExporter(clock, [
    createIdentityAccessContributor({ profiles, sessions, exportJobs }),
  ]);
  const exportFiles = new InMemoryExportFileStore(ids);
  const platformAdmins = new InMemoryPlatformAdminLookup();
  const module = createIdentityAccessModule({
    auth,
    authAdmin,
    profiles,
    preferences: profiles,
    sessions,
    exportJobs,
    exporter,
    exportFiles,
    platformAdmins,
    ids,
  });
  return {
    module,
    clock,
    ids,
    bus,
    auth,
    authAdmin,
    profiles,
    sessions,
    exportJobs,
    exporter,
    exportFiles,
    platformAdmins,
    sessionStorage: new InMemorySessionStorage(),
  };
}
