import {
  selectableAccounts,
  toAccountOption,
  accountLabel,
} from '@/features/accounting/model/account-options';
import { type FinanceContext } from '@/features/accounting/server/scope';
import { fiscalYearOf, previousRange } from '@/features/accounting/shared/dates';
import { financePaths, type ReportKey } from '@/features/accounting/shared/paths';
import { ReportToolbar } from '../components/report-toolbar';
import { AS_OF_REPORTS, loadReport } from '../server/report-loaders';
import { readReportScope, scopeQuery, type SearchParams } from '../server/report-query';
import {
  AgingView,
  DayBookView,
  GeneralLedgerView,
  RegisterView,
  TaxSummaryView,
  TrialBalanceView,
} from './ledger-views';
import {
  BalanceSheetView,
  CashFlowView,
  ComparisonView,
  ExpensesView,
  ProfitAndLossView,
} from './statement-views';

/**
 * A dedicated finance report: the toolbar (period, branch, comparison, account, downloads) and
 * the report's own layout with charts and drill-down links to ledgers, journals and documents.
 */
export async function ReportPageView({
  context,
  reportKey,
  search,
}: {
  readonly context: FinanceContext;
  readonly reportKey: ReportKey;
  readonly search: SearchParams;
}) {
  const scope = await readReportScope(context, search);
  const bundle = await loadReport(context, reportKey, scope.query);
  const { query } = scope;
  const drill = { orgSlug: context.orgSlug, range: query.range };
  const paths = financePaths(context.orgSlug).reports;
  const exportQuery = scopeQuery(query);
  const { report } = bundle;
  const canExport =
    context.can.reportExport && (report.key !== 'general-ledger' || report.dto !== null);
  return (
    <div className="grid gap-6">
      <ReportToolbar
        mode={AS_OF_REPORTS.has(reportKey) ? 'asOf' : 'range'}
        range={query.range}
        asOf={query.asOf}
        today={context.today}
        fiscalYearStartMonth={context.fiscalYearStartMonth}
        branches={
          reportKey === 'receivables-aging' || reportKey === 'payables-aging' ? [] : scope.branches
        }
        branchId={query.branchId}
        canConsolidate={scope.canConsolidate}
        compare={reportKey === 'profit-and-loss' ? { enabled: query.compare } : null}
        accounts={
          reportKey === 'general-ledger'
            ? selectableAccounts(bundle.accounts.map(toAccountOption)).map((account) => ({
                id: account.id,
                label: accountLabel(account),
              }))
            : null
        }
        accountId={query.accountId}
        exports={
          canExport
            ? {
                csv: paths.export(reportKey, 'csv', exportQuery),
                pdf: paths.export(reportKey, 'pdf', exportQuery),
              }
            : null
        }
      />
      {(() => {
        switch (report.key) {
          case 'profit-and-loss':
            return report.comparison ? (
              <ComparisonView
                report={report.comparison}
                drill={drill}
                previous={previousRange(query.range)}
              />
            ) : (
              <ProfitAndLossView report={report.dto} drill={drill} />
            );
          case 'balance-sheet':
            return (
              <BalanceSheetView
                report={report.dto}
                drill={{
                  orgSlug: context.orgSlug,
                  range: {
                    from: fiscalYearOf(query.asOf, context.fiscalYearStartMonth).from,
                    to: query.asOf,
                  },
                }}
              />
            );
          case 'cash-flow':
            return <CashFlowView report={report.dto} drill={drill} />;
          case 'trial-balance':
            return <TrialBalanceView report={report.dto} drill={drill} />;
          case 'general-ledger':
            return <GeneralLedgerView report={report.dto} account={report.account} drill={drill} />;
          case 'day-book':
            return <DayBookView report={report.dto} accounts={bundle.accounts} drill={drill} />;
          case 'expenses-by-category':
            return <ExpensesView report={report.dto} drill={drill} />;
          case 'sales-register':
          case 'purchase-register':
            return (
              <RegisterView report={report.dto} partyNames={bundle.partyNames} drill={drill} />
            );
          case 'tax-summary':
            return <TaxSummaryView report={report.dto} />;
          case 'receivables-aging':
          case 'payables-aging':
            return (
              <AgingView
                report={report.dto}
                partyNames={bundle.partyNames}
                orgSlug={context.orgSlug}
              />
            );
        }
      })()}
    </div>
  );
}
