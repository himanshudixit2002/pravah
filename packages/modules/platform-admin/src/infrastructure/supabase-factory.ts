import { type EventPublisher } from '@pravah/events';
import { CryptoIdGenerator, type IdGenerator } from '@pravah/kernel';
import { type PlatformAdminDeps } from '../application/deps';
import { ValidateImpersonationTokenUseCase } from '../application/impersonation/validate-impersonation-token';
import { createPlatformAdminModule, type PlatformAdminModule } from '../application/module';
import { ReportContentUseCase, type ReportContent } from '../application/moderation/report-content';
import {
  ModerationActionRegistry,
  type ModerationActionHandler,
} from '../domain/moderation-registry';
import {
  type BillingGateway,
  type BlocklistLookup,
  type DocumentUrlSigner,
  type RiskSignalSink,
} from '../domain/ports';
import { BillingPlansGateway, type BillingPlansApi } from './gateways/billing-gateway';
import { FilesDocumentUrlSigner, type FilesApi } from './gateways/document-url-signer';
import {
  SupabaseAdminActionLog,
  SupabaseBlocklistLookup,
  SupabaseBlocklistRepository,
  SupabaseBusinessDirectory,
  SupabaseCategoryRepository,
  SupabaseImpersonationTokens,
  SupabaseJobRunRepository,
  SupabaseModerationCaseRepository,
  SupabaseOutboxMonitor,
  SupabasePlatformAdminRepository,
  SupabasePlatformSettingsRepository,
  SupabaseRiskSignalRepository,
  SupabaseRiskSignalSink,
  SupabaseSystemHealthProbe,
  SupabaseVerificationQueue,
  SupabaseWebhookLogReader,
  outboxAppendedBySql,
  type PlatformAdminClient,
} from './supabase';

export interface SupabasePlatformAdminOptions {
  /**
   * The request's session client (the admin's JWT, or a user's for `ReportContent`): RLS and the
   * platform-admin checks inside every SQL function apply to it.
   */
  readonly client: PlatformAdminClient;
  /**
   * A service-role client, server-only, for the worker-side ports: `RiskSignalSink`,
   * `BlocklistLookup`, recording job runs and the `CustomerMerged` repoint. Workers pass it as
   * `client` too.
   */
  readonly serviceClient: PlatformAdminClient;
  /** billing-plans' module (its public use cases) or a ready `BillingGateway`. */
  readonly billing: BillingPlansApi | BillingGateway;
  /** files' module (`getFileUrl`) or a ready `DocumentUrlSigner`. */
  readonly files: FilesApi | DocumentUrlSigner;
  /** Per-subject moderation handlers the owning modules export (listings, campaigns, ...). */
  readonly moderationHandlers?: readonly ModerationActionHandler[] | undefined;
  readonly ids?: IdGenerator | undefined;
  /** Defaults to `outboxAppendedBySql`: the SQL functions already appended the events. */
  readonly publisher?: EventPublisher | undefined;
}

function billingGatewayOf(billing: BillingPlansApi | BillingGateway): BillingGateway {
  return 'planOf' in billing ? billing : new BillingPlansGateway(billing);
}

function documentSignerOf(files: FilesApi | DocumentUrlSigner): DocumentUrlSigner {
  return 'sign' in files ? files : new FilesDocumentUrlSigner(files);
}

/** Dependencies on Supabase for app composition roots and workers. */
export function createSupabasePlatformAdminDeps(
  options: SupabasePlatformAdminOptions,
): PlatformAdminDeps {
  const { client, serviceClient } = options;
  return {
    businesses: new SupabaseBusinessDirectory(client),
    billing: billingGatewayOf(options.billing),
    verifications: new SupabaseVerificationQueue(client),
    documents: documentSignerOf(options.files),
    admins: new SupabasePlatformAdminRepository(client),
    settings: new SupabasePlatformSettingsRepository(client),
    categories: new SupabaseCategoryRepository(client),
    moderation: new SupabaseModerationCaseRepository(client),
    moderationActions: new ModerationActionRegistry(options.moderationHandlers ?? []),
    riskSignals: new SupabaseRiskSignalRepository(client, serviceClient),
    riskSink: new SupabaseRiskSignalSink(serviceClient),
    blocklist: new SupabaseBlocklistRepository(client),
    blocklistLookup: new SupabaseBlocklistLookup(serviceClient),
    impersonation: new SupabaseImpersonationTokens(client),
    jobs: new SupabaseJobRunRepository(client, serviceClient),
    health: new SupabaseSystemHealthProbe(client),
    outbox: new SupabaseOutboxMonitor(client),
    webhooks: new SupabaseWebhookLogReader(client),
    actions: new SupabaseAdminActionLog(client),
    publisher: options.publisher ?? outboxAppendedBySql,
    ids: options.ids ?? new CryptoIdGenerator(),
  };
}

/** Supabase adapters plus the module in one call. */
export function createSupabasePlatformAdmin(options: SupabasePlatformAdminOptions): {
  readonly deps: PlatformAdminDeps;
  readonly module: PlatformAdminModule;
} {
  const deps = createSupabasePlatformAdminDeps(options);
  return { deps, module: createPlatformAdminModule(deps) };
}

/** `RiskSignalSink` for rewards' and engagement's composition (service-role client). */
export function createSupabaseRiskSignalSink(serviceClient: PlatformAdminClient): RiskSignalSink {
  return new SupabaseRiskSignalSink(serviceClient);
}

/** `BlocklistLookup` for rewards' and engagement's anti-fraud (service-role client). */
export function createSupabaseBlocklistLookup(serviceClient: PlatformAdminClient): BlocklistLookup {
  return new SupabaseBlocklistLookup(serviceClient);
}

/** `ReportContent` for reviews: the reporting use case over the session client of the reporter. */
export function createSupabaseReportContent(client: PlatformAdminClient): ReportContent {
  return new ReportContentUseCase({ moderation: new SupabaseModerationCaseRepository(client) });
}

/**
 * For the web app's `buildActorContext`: validates a "view as" token with the service role (or the
 * admin's session client) without wiring the whole console.
 */
export function createSupabaseImpersonationValidator(
  client: PlatformAdminClient,
): ValidateImpersonationTokenUseCase {
  return new ValidateImpersonationTokenUseCase({
    impersonation: new SupabaseImpersonationTokens(client),
  });
}
