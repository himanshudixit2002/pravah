import { type EventPublisher } from '@pravah/events';
import { type IdGenerator } from '@pravah/kernel';
import { type ModerationActionPort } from '../domain/moderation-registry';
import {
  type AdminActionLog,
  type BillingGateway,
  type BlocklistLookup,
  type BlocklistRepository,
  type BusinessDirectory,
  type CategoryRepository,
  type DocumentUrlSigner,
  type ImpersonationTokens,
  type JobRunRepository,
  type ModerationCaseRepository,
  type OutboxMonitor,
  type PlatformAdminRepository,
  type PlatformSettingsRepository,
  type RiskSignalRepository,
  type RiskSignalSink,
  type SystemHealthProbe,
  type VerificationQueueRepository,
  type WebhookLogReader,
} from '../domain/ports';

/**
 * Everything the use cases of this context need. Composition roots build it once with either the
 * in-memory or the Supabase adapters; each use case declares the subset it uses with `Pick`.
 *
 * `publisher`: every event-producing write is a SQL function that appends to the outbox inside its
 * own transaction, so the Supabase composition injects `outboxAppendedBySql` (a documented no-op);
 * tests and demos inject the `InMemoryEventBus`.
 */
export interface PlatformAdminDeps {
  readonly businesses: BusinessDirectory;
  readonly billing: BillingGateway;
  readonly verifications: VerificationQueueRepository;
  readonly documents: DocumentUrlSigner;
  readonly admins: PlatformAdminRepository;
  readonly settings: PlatformSettingsRepository;
  readonly categories: CategoryRepository;
  readonly moderation: ModerationCaseRepository;
  readonly moderationActions: ModerationActionPort;
  readonly riskSignals: RiskSignalRepository;
  readonly riskSink: RiskSignalSink;
  readonly blocklist: BlocklistRepository;
  readonly blocklistLookup: BlocklistLookup;
  readonly impersonation: ImpersonationTokens;
  readonly jobs: JobRunRepository;
  readonly health: SystemHealthProbe;
  readonly outbox: OutboxMonitor;
  readonly webhooks: WebhookLogReader;
  readonly actions: AdminActionLog;
  readonly publisher: EventPublisher;
  readonly ids: IdGenerator;
}
