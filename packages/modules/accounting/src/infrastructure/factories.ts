import { InMemoryEventBus, type EventPublisher } from '@pravah/events';
import {
  CryptoIdGenerator,
  systemClock,
  unlimitedEntitlements,
  type Clock,
  type EntitlementService,
  type IdGenerator,
} from '@pravah/kernel';
import { type AccountingDeps } from '../application/deps';
import { createAccountingModule, type AccountingModule } from '../application/module';
import { type AccountingExportAdapter, type StatementParser } from '../domain/ports';
import { defaultPostingRules, type PostingRuleRegistry } from '../domain/posting-rules';
import { TallyXmlExporter } from './export/tally-xml-exporter';
import {
  InMemoryAccountRepository,
  InMemoryAccountingDatabase,
  InMemoryAccountingSettingsRepository,
  InMemoryBankAccountRepository,
  InMemoryBudgetRepository,
  InMemoryExchangeRateRepository,
  InMemoryFixedAssetRepository,
  InMemoryJournalRepository,
  InMemoryPeriodRepository,
  InMemoryRecurringJournalRepository,
  InMemoryReportReadModel,
  InMemoryStatementRepository,
} from './in-memory';
import {
  CsvStatementParser,
  UnsupportedExcelStatementParser,
} from './statement-parsers/csv-statement-parser';
import {
  SupabaseAccountRepository,
  SupabaseAccountingSettingsRepository,
  SupabaseBankAccountRepository,
  SupabaseBudgetRepository,
  SupabaseExchangeRateRepository,
  SupabaseFixedAssetRepository,
  SupabaseJournalRepository,
  SupabasePeriodRepository,
  SupabaseRecurringJournalRepository,
  SupabaseReportReadModel,
  SupabaseStatementRepository,
  outboxAppendedBySql,
  type AccountingClient,
} from './supabase';

export interface InMemoryAccountingOptions {
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly publisher?: EventPublisher;
  readonly entitlements?: EntitlementService;
  readonly postingRules?: PostingRuleRegistry;
  readonly exporters?: readonly AccountingExportAdapter[];
  readonly statementParsers?: readonly StatementParser[];
}

export interface InMemoryAccounting {
  readonly db: InMemoryAccountingDatabase;
  readonly deps: AccountingDeps;
  readonly module: AccountingModule;
  readonly settings: InMemoryAccountingSettingsRepository;
}

/** Everything wired to in-memory adapters: tests, demos and other modules' test setups. */
export function createInMemoryAccounting(
  options: InMemoryAccountingOptions = {},
): InMemoryAccounting {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  const db = new InMemoryAccountingDatabase(ids, clock);
  const settings = new InMemoryAccountingSettingsRepository(db);
  const deps: AccountingDeps = {
    accounts: new InMemoryAccountRepository(db),
    journals: new InMemoryJournalRepository(db),
    periods: new InMemoryPeriodRepository(db),
    bankAccounts: new InMemoryBankAccountRepository(db),
    statements: new InMemoryStatementRepository(db),
    budgets: new InMemoryBudgetRepository(db),
    fixedAssets: new InMemoryFixedAssetRepository(db),
    recurring: new InMemoryRecurringJournalRepository(db),
    reports: new InMemoryReportReadModel(db),
    settings,
    exchangeRates: new InMemoryExchangeRateRepository(db),
    exporters: options.exporters ?? [new TallyXmlExporter()],
    statementParsers: options.statementParsers ?? [
      new CsvStatementParser(),
      new UnsupportedExcelStatementParser(),
    ],
    postingRules: options.postingRules ?? defaultPostingRules(),
    publisher: options.publisher ?? new InMemoryEventBus(),
    entitlements: options.entitlements ?? unlimitedEntitlements,
    ids,
  };
  return { db, deps, module: createAccountingModule(deps, { clock }), settings };
}

export interface SupabaseAccountingOptions {
  /** A supabase-js client (RLS client for apps, service-role client for the worker) or a fake. */
  readonly supabase: AccountingClient;
  readonly entitlements: EntitlementService;
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  /** Defaults to `outboxAppendedBySql`: the SQL functions already appended the events. */
  readonly publisher?: EventPublisher;
  readonly postingRules?: PostingRuleRegistry;
  readonly exporters?: readonly AccountingExportAdapter[];
  readonly statementParsers?: readonly StatementParser[];
}

/** Dependencies backed by Supabase (RLS client for apps, service-role client for the event worker and jobs). */
export function createSupabaseAccountingDeps(options: SupabaseAccountingOptions): AccountingDeps {
  const settings = new SupabaseAccountingSettingsRepository(options.supabase);
  return {
    accounts: new SupabaseAccountRepository(options.supabase),
    journals: new SupabaseJournalRepository(options.supabase),
    periods: new SupabasePeriodRepository(options.supabase),
    bankAccounts: new SupabaseBankAccountRepository(options.supabase),
    statements: new SupabaseStatementRepository(options.supabase),
    budgets: new SupabaseBudgetRepository(options.supabase),
    fixedAssets: new SupabaseFixedAssetRepository(options.supabase),
    recurring: new SupabaseRecurringJournalRepository(options.supabase),
    reports: new SupabaseReportReadModel(options.supabase, settings),
    settings,
    exchangeRates: new SupabaseExchangeRateRepository(options.supabase),
    exporters: options.exporters ?? [new TallyXmlExporter()],
    statementParsers: options.statementParsers ?? [
      new CsvStatementParser(),
      new UnsupportedExcelStatementParser(),
    ],
    postingRules: options.postingRules ?? defaultPostingRules(),
    publisher: options.publisher ?? outboxAppendedBySql,
    entitlements: options.entitlements,
    ids: options.ids ?? new CryptoIdGenerator(),
  };
}

/** Supabase adapters plus the module in one call, for app composition roots and the event worker. */
export function createSupabaseAccounting(options: SupabaseAccountingOptions): {
  readonly deps: AccountingDeps;
  readonly module: AccountingModule;
} {
  const deps = createSupabaseAccountingDeps(options);
  return {
    deps,
    module: createAccountingModule(
      deps,
      options.clock === undefined ? {} : { clock: options.clock },
    ),
  };
}
