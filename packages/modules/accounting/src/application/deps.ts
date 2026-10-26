import { type EventPublisher } from '@pravah/events';
import { type EntitlementService, type IdGenerator } from '@pravah/kernel';
import {
  type AccountRepository,
  type AccountingExportAdapter,
  type AccountingSettingsRepository,
  type BankAccountRepository,
  type BudgetRepository,
  type ExchangeRateRepository,
  type FixedAssetRepository,
  type JournalRepository,
  type PeriodRepository,
  type RecurringJournalRepository,
  type ReportReadModel,
  type StatementParser,
  type StatementRepository,
} from '../domain/ports';
import { type PostingRuleRegistry } from '../domain/posting-rules';

/**
 * Everything the use cases of this context need. Composition roots build it once with either the
 * in-memory or the Supabase adapters; each use case declares the subset it uses with `Pick`.
 *
 * `publisher`: in production every event-producing write is a SQL function that appends to the
 * outbox inside its own transaction, so the Supabase composition injects `outboxAppendedBySql`
 * (a documented no-op). Tests and demos inject the `InMemoryEventBus`.
 */
export interface AccountingDeps {
  readonly accounts: AccountRepository;
  readonly journals: JournalRepository;
  readonly periods: PeriodRepository;
  readonly bankAccounts: BankAccountRepository;
  readonly statements: StatementRepository;
  readonly budgets: BudgetRepository;
  readonly fixedAssets: FixedAssetRepository;
  readonly recurring: RecurringJournalRepository;
  readonly reports: ReportReadModel;
  readonly settings: AccountingSettingsRepository;
  readonly exchangeRates: ExchangeRateRepository;
  readonly exporters: readonly AccountingExportAdapter[];
  readonly statementParsers: readonly StatementParser[];
  readonly postingRules: PostingRuleRegistry;
  readonly publisher: EventPublisher;
  readonly entitlements: EntitlementService;
  readonly ids: IdGenerator;
}
