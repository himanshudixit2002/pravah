import { InMemoryEventBus, type EventPublisher } from '@pravah/events';
import {
  CryptoIdGenerator,
  CryptoRandomnessSource,
  noopLogger,
  systemClock,
  unlimitedEntitlements,
  type Clock,
  type EntitlementService,
  type IdGenerator,
  type Logger,
  type RandomnessSource,
} from '@pravah/kernel';
import {
  DEFAULT_ENGAGEMENT_CONFIG,
  type EngagementConfig,
  type EngagementDeps,
} from '../application/deps';
import { createEngagementModule, type EngagementModule } from '../application/module';
import {
  type BlocklistLookup,
  type CaptchaVerifier,
  type CustomerDirectory,
  type DrawProofPublisher,
  type InvoiceEligibility,
  type PublicEntropySource,
  type RiskSignalSink,
} from '../domain/ports';
import {
  EventDrivenInvoiceEligibility,
  InMemoryBlocklistLookup,
  InMemoryCustomerDirectory,
  InMemoryCustomerMergeFolder,
  InMemoryDrawEntryRepository,
  InMemoryDrawProofPublisher,
  InMemoryDrawRepository,
  InMemoryDrawSecretVault,
  InMemoryEngagementReadModel,
  InMemoryEngagementStore,
  InMemoryInstantWinRepository,
  InMemoryInvoiceEligibility,
  InMemoryLoyaltyAccountRepository,
  InMemoryLoyaltyProgramRepository,
  InMemoryPrizeRepository,
  InMemoryReferralRepository,
  InMemoryRiskSignalSink,
  InMemoryWinnerRepository,
} from './in-memory';
import { AnnouncedEntropySource, MockCaptchaVerifier, ProgramRateValueSource } from './services';
import {
  SupabaseCustomerMergeFolder,
  SupabaseDrawEntryRepository,
  SupabaseDrawRepository,
  SupabaseDrawSecretVault,
  SupabaseEngagementReadModel,
  SupabaseInstantWinRepository,
  SupabaseLoyaltyAccountRepository,
  SupabaseLoyaltyProgramRepository,
  SupabasePrizeRepository,
  SupabaseReferralRepository,
  SupabaseWinnerRepository,
  asSupabaseLike,
  type SupabaseClientInput,
} from './supabase';
import { DrawProofsTablePublisher, outboxAppendedBySql } from './supabase/publishers';

export interface InMemoryEngagementOptions {
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly random?: RandomnessSource;
  readonly publisher?: EventPublisher;
  readonly entitlements?: EntitlementService;
  readonly logger?: Logger;
  readonly captcha?: CaptchaVerifier;
  readonly invoiceEligibility?: InvoiceEligibility;
  readonly config?: Partial<EngagementConfig>;
}

export interface InMemoryEngagement {
  readonly store: InMemoryEngagementStore;
  readonly deps: EngagementDeps;
  readonly module: EngagementModule;
  readonly riskSignals: InMemoryRiskSignalSink;
  readonly blocklist: InMemoryBlocklistLookup;
  readonly proofs: InMemoryDrawProofPublisher;
  readonly invoices: InMemoryInvoiceEligibility;
}

/** Everything wired to in-memory adapters: tests, demos and other modules' test setups. */
export function createInMemoryEngagement(
  options: InMemoryEngagementOptions = {},
): InMemoryEngagement {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  const store = new InMemoryEngagementStore(clock, ids);
  const riskSignals = new InMemoryRiskSignalSink();
  const blocklist = new InMemoryBlocklistLookup();
  const proofs = new InMemoryDrawProofPublisher();
  const invoices = new InMemoryInvoiceEligibility();
  const deps: EngagementDeps = {
    prizes: new InMemoryPrizeRepository(store),
    draws: new InMemoryDrawRepository(store),
    entries: new InMemoryDrawEntryRepository(store),
    secrets: new InMemoryDrawSecretVault(store),
    winners: new InMemoryWinnerRepository(store),
    instantWin: new InMemoryInstantWinRepository(store),
    programs: new InMemoryLoyaltyProgramRepository(store),
    accounts: new InMemoryLoyaltyAccountRepository(store),
    referrals: new InMemoryReferralRepository(store),
    merges: new InMemoryCustomerMergeFolder(store),
    readModel: new InMemoryEngagementReadModel(store),
    customers: new InMemoryCustomerDirectory(store),
    captcha: options.captcha ?? new MockCaptchaVerifier(),
    entropy: new AnnouncedEntropySource(),
    proofPublisher: proofs,
    accountingValue: new ProgramRateValueSource(),
    invoiceEligibility: options.invoiceEligibility ?? invoices,
    riskSignals,
    blocklist,
    publisher: options.publisher ?? new InMemoryEventBus(),
    entitlements: options.entitlements ?? unlimitedEntitlements,
    ids,
    random: options.random ?? new CryptoRandomnessSource(),
    clock,
    logger: options.logger ?? noopLogger,
    config: { ...DEFAULT_ENGAGEMENT_CONFIG, ...options.config },
  };
  return {
    store,
    deps,
    module: createEngagementModule(deps),
    riskSignals,
    blocklist,
    proofs,
    invoices,
  };
}

export interface SupabaseEngagementOptions {
  /** The caller's RLS-bound client (members and customers); the service client in workers and jobs. */
  readonly client: SupabaseClientInput;
  /** Service-role client for server-only functions: seeds, runs, plays, grants, points, folds. */
  readonly serviceClient: SupabaseClientInput;
  readonly entitlements: EntitlementService;
  /** Usually `new CustomersModuleDirectory(...)` over the customers module's Supabase adapters. */
  readonly customers: CustomerDirectory;
  /** Rewards' Turnstile verifier in production; `MockCaptchaVerifier` locally. */
  readonly captcha: CaptchaVerifier;
  /** `PlatformAdminRiskSignalSink` over platform-admin's sink. */
  readonly riskSignals: RiskSignalSink;
  /** `PlatformAdminBlocklistLookup` over platform-admin's lookup. */
  readonly blocklist: BlocklistLookup;
  readonly proofPublisher?: DrawProofPublisher;
  readonly invoiceEligibility?: InvoiceEligibility;
  readonly entropy?: PublicEntropySource;
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly random?: RandomnessSource;
  readonly logger?: Logger;
  /** Defaults to `outboxAppendedBySql`: the SQL functions already appended the events. */
  readonly publisher?: EventPublisher;
  readonly config?: Partial<EngagementConfig>;
}

/** Dependencies backed by Supabase, for app composition roots, Edge Functions and the event worker. */
export function createSupabaseEngagementDeps(options: SupabaseEngagementOptions): EngagementDeps {
  const session = asSupabaseLike(options.client);
  const service = asSupabaseLike(options.serviceClient);
  return {
    prizes: new SupabasePrizeRepository(session),
    draws: new SupabaseDrawRepository(session, service),
    entries: new SupabaseDrawEntryRepository(session, service),
    secrets: new SupabaseDrawSecretVault(service),
    winners: new SupabaseWinnerRepository(session),
    instantWin: new SupabaseInstantWinRepository(session, service),
    programs: new SupabaseLoyaltyProgramRepository(session),
    accounts: new SupabaseLoyaltyAccountRepository(session, service),
    referrals: new SupabaseReferralRepository(session, service),
    merges: new SupabaseCustomerMergeFolder(service),
    readModel: new SupabaseEngagementReadModel(session),
    customers: options.customers,
    captcha: options.captcha,
    entropy: options.entropy ?? new AnnouncedEntropySource(),
    proofPublisher: options.proofPublisher ?? new DrawProofsTablePublisher(),
    accountingValue: new ProgramRateValueSource(),
    invoiceEligibility: options.invoiceEligibility ?? new EventDrivenInvoiceEligibility(),
    riskSignals: options.riskSignals,
    blocklist: options.blocklist,
    publisher: options.publisher ?? outboxAppendedBySql,
    entitlements: options.entitlements,
    ids: options.ids ?? new CryptoIdGenerator(),
    random: options.random ?? new CryptoRandomnessSource(),
    clock: options.clock ?? systemClock,
    logger: options.logger ?? noopLogger,
    config: { ...DEFAULT_ENGAGEMENT_CONFIG, ...options.config },
  };
}

/** Supabase adapters plus the module in one call. */
export function createSupabaseEngagement(options: SupabaseEngagementOptions): {
  readonly deps: EngagementDeps;
  readonly module: EngagementModule;
} {
  const deps = createSupabaseEngagementDeps(options);
  return { deps, module: createEngagementModule(deps) };
}

export { createEngagementModule };
