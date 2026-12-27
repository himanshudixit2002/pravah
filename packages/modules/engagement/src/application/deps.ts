import { type EventPublisher } from '@pravah/events';
import {
  type Clock,
  type EntitlementService,
  type IdGenerator,
  type Logger,
  type RandomnessSource,
} from '@pravah/kernel';
import {
  type BlocklistLookup,
  type CaptchaVerifier,
  type CustomerDirectory,
  type CustomerMergeFolder,
  type DrawEntryRepository,
  type DrawProofPublisher,
  type DrawRepository,
  type DrawSecretVault,
  type EngagementReadModel,
  type InstantWinRepository,
  type InvoiceEligibility,
  type LoyaltyAccountRepository,
  type LoyaltyAccountingValueSource,
  type LoyaltyProgramRepository,
  type PrizeRepository,
  type PublicEntropySource,
  type ReferralRepository,
  type RiskSignalSink,
  type WinnerRepository,
} from '../domain/ports';

export interface EngagementConfig {
  /** Public origin for referral links, e.g. `https://pravah.app`. */
  readonly referralBaseUrl: string;
  /** How many times a write retries after a lost race (stale entry list, exhausted budget). */
  readonly writeRetries: number;
}

export const DEFAULT_ENGAGEMENT_CONFIG: EngagementConfig = {
  referralBaseUrl: 'https://pravah.app',
  writeRetries: 3,
};

/**
 * Everything the use cases need. Composition roots build it once with in-memory or Supabase adapters;
 * each use case declares the subset it uses with `Pick`.
 *
 * `publisher`: in production every event-producing write is a SQL function that appends to the outbox
 * in its own transaction, so the Supabase composition injects a no-op (`outboxAppendedBySql`). Tests and
 * demos inject the `InMemoryEventBus`.
 */
export interface EngagementDeps {
  readonly prizes: PrizeRepository;
  readonly draws: DrawRepository;
  readonly entries: DrawEntryRepository;
  readonly secrets: DrawSecretVault;
  readonly winners: WinnerRepository;
  readonly instantWin: InstantWinRepository;
  readonly programs: LoyaltyProgramRepository;
  readonly accounts: LoyaltyAccountRepository;
  readonly referrals: ReferralRepository;
  readonly merges: CustomerMergeFolder;
  readonly readModel: EngagementReadModel;
  readonly customers: CustomerDirectory;
  readonly captcha: CaptchaVerifier;
  readonly entropy: PublicEntropySource;
  readonly proofPublisher: DrawProofPublisher;
  readonly accountingValue: LoyaltyAccountingValueSource;
  readonly invoiceEligibility: InvoiceEligibility;
  readonly riskSignals: RiskSignalSink;
  readonly blocklist: BlocklistLookup;
  readonly publisher: EventPublisher;
  readonly entitlements: EntitlementService;
  readonly ids: IdGenerator;
  readonly random: RandomnessSource;
  /** Time for event handlers and jobs, which have no request context. */
  readonly clock: Clock;
  readonly logger: Logger;
  readonly config: EngagementConfig;
}
