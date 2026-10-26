import { type AnyEventHandler } from '@pravah/events';
import { type Clock } from '@pravah/kernel';
import { AddFixedAssetUseCase } from './add-fixed-asset';
import { ApproveJournalUseCase } from './approve-journal';
import { AutoCategorizeUseCase } from './auto-categorize';
import { CloseFiscalYearUseCase } from './close-fiscal-year';
import { CreateAccountUseCase } from './create-account';
import { CreateBankAccountUseCase } from './create-bank-account';
import { CreateRecurringJournalUseCase } from './create-recurring-journal';
import { type AccountingDeps } from './deps';
import { DisposeFixedAssetUseCase } from './dispose-fixed-asset';
import { ExportToTallyUseCase } from './export-to-tally';
import { autoPostingHandlers } from './handlers/auto-post';
import { invoiceVoidedHandler } from './handlers/invoice-voided';
import { organizationCreatedHandler } from './handlers/organization-created';
import { ImportBankStatementUseCase } from './import-bank-statement';
import { ImportOpeningBalancesUseCase } from './import-opening-balances';
import { InitializeChartUseCase } from './initialize-chart';
import { LockPeriodUseCase, UnlockPeriodUseCase } from './lock-period';
import { MatchStatementLineUseCase } from './match-statement-line';
import { PostManualJournalUseCase } from './post-manual-journal';
import { ComparePeriodsQuery } from './queries/compare-periods';
import { GetAgingQuery } from './queries/get-aging';
import { GetBalanceSheetQuery } from './queries/get-balance-sheet';
import { GetBudgetVsActualQuery } from './queries/get-budget-vs-actual';
import { GetCashFlowQuery } from './queries/get-cash-flow';
import { GetDayBookQuery } from './queries/get-day-book';
import { GetExpensesByCategoryQuery } from './queries/get-expenses-by-category';
import { GetGeneralLedgerQuery } from './queries/get-general-ledger';
import { GetJournalQuery, ListJournalsQuery } from './queries/get-journal';
import { GetPartyStatementQuery } from './queries/get-party-statement';
import { GetProfitAndLossQuery } from './queries/get-profit-and-loss';
import { GetPurchaseRegisterQuery, GetSalesRegisterQuery } from './queries/get-registers';
import { GetAccountingSettingsQuery } from './queries/get-settings';
import { GetAccountingStatusQuery } from './queries/get-status';
import { GetTaxSummaryQuery } from './queries/get-tax-summary';
import { GetTrialBalanceQuery } from './queries/get-trial-balance';
import { ListAccountsQuery } from './queries/list-accounts';
import { GetDepreciationScheduleQuery, ListFixedAssetsQuery } from './queries/list-assets';
import {
  ListBankAccountsQuery,
  ListReconciliationRulesQuery,
  ListReconciliationsQuery,
  ListStatementLinesQuery,
} from './queries/list-banking';
import { ListBudgetsQuery, ListRecurringJournalsQuery } from './queries/list-misc';
import { EnsurePeriodQuery, ListFiscalYearsQuery, ListPeriodsQuery } from './queries/list-periods';
import { ReconcileUseCase } from './reconcile';
import { RecordTransferUseCase } from './record-transfer';
import { RejectJournalUseCase } from './reject-journal';
import { ReverseJournalUseCase } from './reverse-journal';
import { RunDepreciationUseCase } from './run-depreciation';
import { RunRecurringJournalsUseCase } from './run-recurring-journals';
import { SaveReconciliationRuleUseCase } from './save-reconciliation-rule';
import { SetBudgetUseCase } from './set-budget';
import { UpdateAccountUseCase } from './update-account';
import { UpdateAccountingPolicyUseCase } from './update-accounting-policy';

/** Every use case, query and handler of the context, wired to one set of dependencies. */
export interface AccountingModule {
  readonly useCases: {
    readonly initializeChart: InitializeChartUseCase;
    readonly createAccount: CreateAccountUseCase;
    readonly updateAccount: UpdateAccountUseCase;
    readonly updateAccountingPolicy: UpdateAccountingPolicyUseCase;
    readonly postManualJournal: PostManualJournalUseCase;
    readonly approveJournal: ApproveJournalUseCase;
    readonly rejectJournal: RejectJournalUseCase;
    readonly reverseJournal: ReverseJournalUseCase;
    readonly createRecurringJournal: CreateRecurringJournalUseCase;
    readonly runRecurringJournals: RunRecurringJournalsUseCase;
    readonly lockPeriod: LockPeriodUseCase;
    readonly unlockPeriod: UnlockPeriodUseCase;
    readonly closeFiscalYear: CloseFiscalYearUseCase;
    readonly importOpeningBalances: ImportOpeningBalancesUseCase;
    readonly createBankAccount: CreateBankAccountUseCase;
    readonly importBankStatement: ImportBankStatementUseCase;
    readonly autoCategorize: AutoCategorizeUseCase;
    readonly saveReconciliationRule: SaveReconciliationRuleUseCase;
    readonly matchStatementLine: MatchStatementLineUseCase;
    readonly reconcile: ReconcileUseCase;
    readonly recordTransfer: RecordTransferUseCase;
    readonly setBudget: SetBudgetUseCase;
    readonly addFixedAsset: AddFixedAssetUseCase;
    readonly runDepreciation: RunDepreciationUseCase;
    readonly disposeFixedAsset: DisposeFixedAssetUseCase;
    readonly exportToTally: ExportToTallyUseCase;
  };
  readonly queries: {
    readonly listAccounts: ListAccountsQuery;
    readonly getJournal: GetJournalQuery;
    readonly listJournals: ListJournalsQuery;
    readonly listFiscalYears: ListFiscalYearsQuery;
    readonly listPeriods: ListPeriodsQuery;
    readonly ensurePeriod: EnsurePeriodQuery;
    readonly listBankAccounts: ListBankAccountsQuery;
    readonly listStatementLines: ListStatementLinesQuery;
    readonly listReconciliationRules: ListReconciliationRulesQuery;
    readonly listReconciliations: ListReconciliationsQuery;
    readonly listRecurringJournals: ListRecurringJournalsQuery;
    readonly listBudgets: ListBudgetsQuery;
    readonly listFixedAssets: ListFixedAssetsQuery;
    readonly getDepreciationSchedule: GetDepreciationScheduleQuery;
    readonly getTrialBalance: GetTrialBalanceQuery;
    readonly getProfitAndLoss: GetProfitAndLossQuery;
    readonly getBalanceSheet: GetBalanceSheetQuery;
    readonly getCashFlow: GetCashFlowQuery;
    readonly getGeneralLedger: GetGeneralLedgerQuery;
    readonly getDayBook: GetDayBookQuery;
    readonly getSalesRegister: GetSalesRegisterQuery;
    readonly getPurchaseRegister: GetPurchaseRegisterQuery;
    readonly getAging: GetAgingQuery;
    readonly getPartyStatement: GetPartyStatementQuery;
    readonly getExpensesByCategory: GetExpensesByCategoryQuery;
    readonly comparePeriods: ComparePeriodsQuery;
    readonly getBudgetVsActual: GetBudgetVsActualQuery;
    readonly getTaxSummary: GetTaxSummaryQuery;
    readonly getAccountingSettings: GetAccountingSettingsQuery;
    readonly getAccountingStatus: GetAccountingStatusQuery;
  };
  /** Subscribers to register with the event dispatcher (`accounting.on<Event>`). */
  readonly handlers: readonly AnyEventHandler[];
}

export interface AccountingModuleOptions {
  /** Clock the event handlers stamp journals with (they have no `ActorContext`). */
  readonly clock?: Clock;
}

export function createAccountingModule(
  deps: AccountingDeps,
  options: AccountingModuleOptions = {},
): AccountingModule {
  const handlerDeps = options.clock === undefined ? deps : { ...deps, clock: options.clock };
  return {
    useCases: {
      initializeChart: new InitializeChartUseCase(deps),
      createAccount: new CreateAccountUseCase(deps),
      updateAccount: new UpdateAccountUseCase(deps),
      updateAccountingPolicy: new UpdateAccountingPolicyUseCase(deps),
      postManualJournal: new PostManualJournalUseCase(deps),
      approveJournal: new ApproveJournalUseCase(deps),
      rejectJournal: new RejectJournalUseCase(deps),
      reverseJournal: new ReverseJournalUseCase(deps),
      createRecurringJournal: new CreateRecurringJournalUseCase(deps),
      runRecurringJournals: new RunRecurringJournalsUseCase(deps),
      lockPeriod: new LockPeriodUseCase(deps),
      unlockPeriod: new UnlockPeriodUseCase(deps),
      closeFiscalYear: new CloseFiscalYearUseCase(deps),
      importOpeningBalances: new ImportOpeningBalancesUseCase(deps),
      createBankAccount: new CreateBankAccountUseCase(deps),
      importBankStatement: new ImportBankStatementUseCase(deps),
      autoCategorize: new AutoCategorizeUseCase(deps),
      saveReconciliationRule: new SaveReconciliationRuleUseCase(deps),
      matchStatementLine: new MatchStatementLineUseCase(deps),
      reconcile: new ReconcileUseCase(deps),
      recordTransfer: new RecordTransferUseCase(deps),
      setBudget: new SetBudgetUseCase(deps),
      addFixedAsset: new AddFixedAssetUseCase(deps),
      runDepreciation: new RunDepreciationUseCase(deps),
      disposeFixedAsset: new DisposeFixedAssetUseCase(deps),
      exportToTally: new ExportToTallyUseCase(deps),
    },
    queries: {
      listAccounts: new ListAccountsQuery(deps),
      getJournal: new GetJournalQuery(deps),
      listJournals: new ListJournalsQuery(deps),
      listFiscalYears: new ListFiscalYearsQuery(deps),
      listPeriods: new ListPeriodsQuery(deps),
      ensurePeriod: new EnsurePeriodQuery(deps),
      listBankAccounts: new ListBankAccountsQuery(deps),
      listStatementLines: new ListStatementLinesQuery(deps),
      listReconciliationRules: new ListReconciliationRulesQuery(deps),
      listReconciliations: new ListReconciliationsQuery(deps),
      listRecurringJournals: new ListRecurringJournalsQuery(deps),
      listBudgets: new ListBudgetsQuery(deps),
      listFixedAssets: new ListFixedAssetsQuery(deps),
      getDepreciationSchedule: new GetDepreciationScheduleQuery(deps),
      getTrialBalance: new GetTrialBalanceQuery(deps),
      getProfitAndLoss: new GetProfitAndLossQuery(deps),
      getBalanceSheet: new GetBalanceSheetQuery(deps),
      getCashFlow: new GetCashFlowQuery(deps),
      getGeneralLedger: new GetGeneralLedgerQuery(deps),
      getDayBook: new GetDayBookQuery(deps),
      getSalesRegister: new GetSalesRegisterQuery(deps),
      getPurchaseRegister: new GetPurchaseRegisterQuery(deps),
      getAging: new GetAgingQuery(deps),
      getPartyStatement: new GetPartyStatementQuery(deps),
      getExpensesByCategory: new GetExpensesByCategoryQuery(deps),
      comparePeriods: new ComparePeriodsQuery(deps),
      getBudgetVsActual: new GetBudgetVsActualQuery(deps),
      getTaxSummary: new GetTaxSummaryQuery(deps),
      getAccountingSettings: new GetAccountingSettingsQuery(deps),
      getAccountingStatus: new GetAccountingStatusQuery(deps),
    },
    handlers: [
      ...autoPostingHandlers(handlerDeps),
      invoiceVoidedHandler(handlerDeps),
      organizationCreatedHandler(deps),
    ],
  };
}
