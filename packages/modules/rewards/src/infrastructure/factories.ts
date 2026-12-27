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
import { DEFAULT_REWARDS_CONFIG, type RewardsConfig } from '../application/config';
import { type RewardsDeps } from '../application/deps';
import { createRewardsModule, type RewardsModule } from '../application/module';
import { SecureCodeGenerator } from '../domain/codes';
import { createDefaultRegistries } from '../domain/rules/defaults';
import { type RuleRegistries } from '../domain/rules/registry';
import { HmacVoucherQrSigner } from './crypto';
import {
  InMemoryClaimEvidenceFiles,
  InMemoryClaimantResolver,
  InMemoryCodeExportStore,
  InMemoryCustomerFacts,
  InMemoryFraudBlocklist,
  InMemoryInvoiceLookup,
  InMemoryInvoiceQrVerifier,
  InMemoryRiskSignalReporter,
  MockCaptchaVerifier,
} from './fakes';
import {
  InMemoryAwardRepository,
  InMemoryCampaignRepository,
  InMemoryClaimRepository,
  InMemoryClawbackRepository,
  InMemoryCodeJobRepository,
  InMemoryCouponRepository,
  InMemoryCustomerMergeFolder,
  InMemoryImportedSalesRepository,
  InMemoryPurchaseLedger,
  InMemoryRedemptionRepository,
  InMemoryRewardsStore,
  InMemoryRuleEvaluationLog,
  InMemoryVelocityCounter,
  InMemoryVoucherRepository,
  InMemoryWalletReadModel,
} from './in-memory';
import { SalesInvoiceFingerprinter } from './integrations/sales';

/** A fixed secret for tests and demos only; production reads `REWARDS_QR_SECRET`. */
export const IN_MEMORY_QR_SECRET = 'in-memory-voucher-qr-secret-for-tests-and-demos';

export interface InMemoryRewardsOptions {
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly random?: RandomnessSource;
  readonly publisher?: EventPublisher;
  readonly entitlements?: EntitlementService;
  readonly config?: Partial<RewardsConfig>;
  readonly registries?: RuleRegistries;
  readonly logger?: Logger;
  readonly qrSecret?: string;
}

/** The stand-ins for other modules and services, exposed so tests can seed them. */
export interface InMemoryRewardsFakes {
  readonly invoices: InMemoryInvoiceLookup;
  readonly invoiceQr: InMemoryInvoiceQrVerifier;
  readonly customers: InMemoryCustomerFacts;
  readonly claimants: InMemoryClaimantResolver;
  readonly evidence: InMemoryClaimEvidenceFiles;
  readonly codeExports: InMemoryCodeExportStore;
  readonly captcha: MockCaptchaVerifier;
  readonly blocklist: InMemoryFraudBlocklist;
  readonly riskSignals: InMemoryRiskSignalReporter;
}

export interface InMemoryRewards {
  readonly store: InMemoryRewardsStore;
  readonly deps: RewardsDeps;
  readonly module: RewardsModule;
  readonly fakes: InMemoryRewardsFakes;
}

/** Everything wired to in-memory adapters: tests, demos and other modules' test setups. */
export function createInMemoryRewards(options: InMemoryRewardsOptions = {}): InMemoryRewards {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  const codes = new SecureCodeGenerator(options.random ?? new CryptoRandomnessSource());
  const entitlements = options.entitlements ?? unlimitedEntitlements;
  const store = new InMemoryRewardsStore(options.publisher ?? new InMemoryEventBus(), ids, clock, codes);
  const purchases = new InMemoryPurchaseLedger(store);
  const fakes: InMemoryRewardsFakes = {
    invoices: new InMemoryInvoiceLookup(),
    invoiceQr: new InMemoryInvoiceQrVerifier(),
    customers: new InMemoryCustomerFacts(),
    claimants: new InMemoryClaimantResolver(),
    evidence: new InMemoryClaimEvidenceFiles(),
    codeExports: new InMemoryCodeExportStore(() => ids.next()),
    captcha: new MockCaptchaVerifier(),
    blocklist: new InMemoryFraudBlocklist(),
    riskSignals: new InMemoryRiskSignalReporter(),
  };
  const deps: RewardsDeps = {
    campaigns: new InMemoryCampaignRepository(store, entitlements),
    awards: new InMemoryAwardRepository(store),
    traces: new InMemoryRuleEvaluationLog(store),
    vouchers: new InMemoryVoucherRepository(store),
    coupons: new InMemoryCouponRepository(store),
    redemptions: new InMemoryRedemptionRepository(store),
    clawbacks: new InMemoryClawbackRepository(store),
    claims: new InMemoryClaimRepository(store),
    velocity: new InMemoryVelocityCounter(store),
    importedSales: new InMemoryImportedSalesRepository(store),
    codeJobs: new InMemoryCodeJobRepository(store),
    purchases,
    history: purchases,
    wallet: new InMemoryWalletReadModel(store),
    merges: new InMemoryCustomerMergeFolder(store),
    invoices: fakes.invoices,
    invoiceQr: fakes.invoiceQr,
    fingerprints: new SalesInvoiceFingerprinter(),
    customers: fakes.customers,
    claimants: fakes.claimants,
    evidence: fakes.evidence,
    codeExports: fakes.codeExports,
    captcha: fakes.captcha,
    blocklist: fakes.blocklist,
    riskSignals: fakes.riskSignals,
    qrSigner: new HmacVoucherQrSigner(options.qrSecret ?? IN_MEMORY_QR_SECRET),
    codes,
    entitlements,
    registries: options.registries ?? createDefaultRegistries(),
    ids,
    clock,
    logger: options.logger ?? noopLogger,
    config: { ...DEFAULT_REWARDS_CONFIG, ...options.config },
  };
  return { store, deps, module: createRewardsModule(deps), fakes };
}
