import { type Clock, type EntitlementService, type IdGenerator, type Logger } from '@pravah/kernel';
import { type CodeGenerator } from '../domain/codes';
import {
  type AwardRepository,
  type BulkCodeJobRepository,
  type CaptchaVerifier,
  type CampaignRepository,
  type ClaimEvidenceFiles,
  type ClaimRepository,
  type ClaimantResolver,
  type ClawbackRepository,
  type CodeExportStore,
  type CouponRepository,
  type CustomerFactsSource,
  type CustomerMergeFolder,
  type FraudBlocklist,
  type ImportedSalesRepository,
  type InvoiceFingerprinter,
  type InvoiceHistorySource,
  type InvoiceLookup,
  type InvoiceQrVerifier,
  type PurchaseLedger,
  type RedemptionRepository,
  type RiskSignalReporter,
  type RuleEvaluationLog,
  type VelocityCounter,
  type VoucherQrSigner,
  type VoucherRepository,
  type WalletReadModel,
} from '../domain/ports';
import { type RuleRegistries } from '../domain/rules/registry';
import { type RewardsConfig } from './config';

/**
 * Everything the rewards use cases, queries and handlers need. Composition roots build it once with
 * in-memory or Supabase adapters; each use case takes the subset it uses. Writes that produce events
 * are adapter-owned (ADR-0051): the SQL functions append them, the in-memory adapters publish them.
 */
export interface RewardsDeps {
  // This context's stores
  readonly campaigns: CampaignRepository;
  readonly awards: AwardRepository;
  readonly traces: RuleEvaluationLog;
  readonly vouchers: VoucherRepository;
  readonly coupons: CouponRepository;
  readonly redemptions: RedemptionRepository;
  readonly clawbacks: ClawbackRepository;
  readonly claims: ClaimRepository;
  readonly velocity: VelocityCounter;
  readonly importedSales: ImportedSalesRepository;
  readonly codeJobs: BulkCodeJobRepository;
  readonly purchases: PurchaseLedger;
  readonly history: InvoiceHistorySource;
  readonly wallet: WalletReadModel;
  readonly merges: CustomerMergeFolder;
  // Other modules and external services (behind ports)
  readonly invoices: InvoiceLookup;
  readonly invoiceQr: InvoiceQrVerifier;
  readonly fingerprints: InvoiceFingerprinter;
  readonly customers: CustomerFactsSource;
  readonly claimants: ClaimantResolver;
  readonly evidence: ClaimEvidenceFiles;
  readonly codeExports: CodeExportStore;
  readonly captcha: CaptchaVerifier;
  readonly blocklist: FraudBlocklist;
  readonly riskSignals: RiskSignalReporter;
  readonly qrSigner: VoucherQrSigner;
  readonly codes: CodeGenerator;
  readonly entitlements: EntitlementService;
  // Policy and plumbing
  readonly registries: RuleRegistries;
  readonly ids: IdGenerator;
  /** For event handlers and jobs, which run without an `ActorContext`. */
  readonly clock: Clock;
  readonly logger: Logger;
  readonly config: RewardsConfig;
}
