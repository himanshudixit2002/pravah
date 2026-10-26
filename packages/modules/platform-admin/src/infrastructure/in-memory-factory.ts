import { createInMemoryAudit, type InMemoryAuditModule } from '@pravah/audit';
import { InMemoryEventBus, type EventPublisher } from '@pravah/events';
import {
  CryptoIdGenerator,
  CryptoRandomnessSource,
  noopLogger,
  systemClock,
  type Clock,
  type IdGenerator,
  type Logger,
  type RandomnessSource,
} from '@pravah/kernel';
import { type PlatformAdminDeps } from '../application/deps';
import { createPlatformAdminModule, type PlatformAdminModule } from '../application/module';
import {
  ModerationActionRegistry,
  type ModerationActionHandler,
} from '../domain/moderation-registry';
import { type BillingGateway, type DocumentUrlSigner, type TokenHasher } from '../domain/ports';
import { InMemoryBillingGateway } from './gateways/billing-gateway';
import { InMemoryDocumentUrlSigner } from './gateways/document-url-signer';
import { WebCryptoTokenHasher } from './gateways/token-hasher';
import {
  InMemoryAdminActionLog,
  InMemoryBlocklistLookup,
  InMemoryBlocklistRepository,
  InMemoryBusinessDirectory,
  InMemoryCategoryRepository,
  InMemoryImpersonationTokens,
  InMemoryJobRunRepository,
  InMemoryModerationCaseRepository,
  InMemoryOutboxMonitor,
  InMemoryPlatformAdminDatabase,
  InMemoryPlatformAdminRepository,
  InMemoryPlatformSettingsRepository,
  InMemoryRiskSignalRepository,
  InMemoryRiskSignalSink,
  InMemorySystemHealthProbe,
  InMemoryVerificationQueue,
  InMemoryWebhookLogReader,
} from './in-memory';
import { PlatformAdminTestKit } from './test-kit';

export interface InMemoryPlatformAdminOptions {
  readonly clock?: Clock | undefined;
  readonly ids?: IdGenerator | undefined;
  readonly random?: RandomnessSource | undefined;
  readonly logger?: Logger | undefined;
  /** Receives the published events (tests pass the harness bus). */
  readonly publisher?: EventPublisher | undefined;
  /** Share an audit module with other in-memory modules; one is created otherwise. */
  readonly audit?: InMemoryAuditModule | undefined;
  readonly moderationHandlers?: readonly ModerationActionHandler[] | undefined;
  readonly billing?: BillingGateway | undefined;
  readonly documents?: DocumentUrlSigner | undefined;
  readonly hasher?: TokenHasher | undefined;
}

export interface InMemoryPlatformAdmin {
  readonly db: InMemoryPlatformAdminDatabase;
  readonly deps: PlatformAdminDeps;
  readonly module: PlatformAdminModule;
  readonly audit: InMemoryAuditModule;
  readonly billing: BillingGateway;
  readonly documents: DocumentUrlSigner;
  readonly moderationActions: ModerationActionRegistry;
  readonly kit: PlatformAdminTestKit;
}

/**
 * Everything on in-memory adapters: this module's tests, demos, and the tests of modules that use
 * its ports (rewards and engagement: `module.ports.blocklistLookup` / `riskSignalSink`; reviews:
 * `module.ports.reportContent`). Seed data with `kit`.
 */
export function createInMemoryPlatformAdmin(
  options: InMemoryPlatformAdminOptions = {},
): InMemoryPlatformAdmin {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  const audit = options.audit ?? createInMemoryAudit({ clock, ids });
  const db = new InMemoryPlatformAdminDatabase({
    clock,
    ids,
    logger: options.logger ?? noopLogger,
    trail: audit.trail,
    sessions: audit.sessions,
  });
  const billing = options.billing ?? new InMemoryBillingGateway(clock);
  const documents = options.documents ?? new InMemoryDocumentUrlSigner(clock);
  const moderationActions = new ModerationActionRegistry(options.moderationHandlers ?? []);
  const deps: PlatformAdminDeps = {
    businesses: new InMemoryBusinessDirectory(db),
    billing,
    verifications: new InMemoryVerificationQueue(db),
    documents,
    admins: new InMemoryPlatformAdminRepository(db),
    settings: new InMemoryPlatformSettingsRepository(db),
    categories: new InMemoryCategoryRepository(db),
    moderation: new InMemoryModerationCaseRepository(db),
    moderationActions,
    riskSignals: new InMemoryRiskSignalRepository(db),
    riskSink: new InMemoryRiskSignalSink(db),
    blocklist: new InMemoryBlocklistRepository(db),
    blocklistLookup: new InMemoryBlocklistLookup(db),
    impersonation: new InMemoryImpersonationTokens(
      db,
      options.hasher ?? new WebCryptoTokenHasher(),
      options.random ?? new CryptoRandomnessSource(),
    ),
    jobs: new InMemoryJobRunRepository(db),
    health: new InMemorySystemHealthProbe(db),
    outbox: new InMemoryOutboxMonitor(db),
    webhooks: new InMemoryWebhookLogReader(db),
    actions: new InMemoryAdminActionLog(db),
    publisher: options.publisher ?? new InMemoryEventBus(),
    ids,
  };
  return {
    db,
    deps,
    module: createPlatformAdminModule(deps),
    audit,
    billing,
    documents,
    moderationActions,
    kit: new PlatformAdminTestKit(db),
  };
}
