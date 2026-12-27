import 'server-only';
import {
  type AccountDto,
  type AgingDto,
  type BalanceSheetDto,
  type CashFlowDto,
  type DayBookDto,
  type ExpensesByCategoryDto,
  type GeneralLedgerDto,
  type PeriodComparisonDto,
  type ProfitAndLossDto,
  type RegisterDto,
  type TaxSummaryDto,
  type TrialBalanceDto,
} from '@pravah/accounting';
import { getTranslations } from 'next-intl/server';
import { type AppLocale } from '@/i18n/config';
import { getLedgerLabels } from '@/features/accounting/server/labels';
import { resolvePartyNames, shortReference } from '@/features/accounting/server/party-names';
import { valueOrFail } from '@/features/accounting/server/results';
import { type FinanceContext, type FinanceFeature } from '@/features/accounting/server/scope';
import { previousRange, type DateRange } from '@/features/accounting/shared/dates';
import { type ReportKey } from '@/features/accounting/shared/paths';
import { type ExportTable } from '../model/export-table';
import {
  agingTable,
  balanceSheetTable,
  cashFlowTable,
  comparisonTable,
  dayBookTable,
  expensesTable,
  generalLedgerTable,
  profitAndLossTable,
  registerTable,
  taxSummaryTable,
  trialBalanceTable,
  type StatementColumnKey,
  type StatementLabels,
  type StatementRowKey,
} from '../model/statements';

/** What a dedicated report page reads from its URL. */
export interface ReportQuery {
  readonly range: DateRange;
  readonly asOf: string;
  /** null = consolidated (every branch). */
  readonly branchId: string | null;
  readonly branchName: string | null;
  readonly accountId: string | null;
  readonly compare: boolean;
}

/** The plan tier each finance report needs (ADR-0080: registers and tax views are full). */
export const REPORT_FEATURE: Readonly<Record<ReportKey, FinanceFeature>> = {
  'profit-and-loss': 'accounting.basic',
  'balance-sheet': 'accounting.basic',
  'cash-flow': 'accounting.basic',
  'trial-balance': 'accounting.basic',
  'general-ledger': 'accounting.basic',
  'day-book': 'accounting.basic',
  'expenses-by-category': 'accounting.basic',
  'receivables-aging': 'accounting.basic',
  'payables-aging': 'accounting.basic',
  'sales-register': 'accounting.full',
  'purchase-register': 'accounting.full',
  'tax-summary': 'accounting.full',
};

/** Reports read at a date rather than over a range. */
export const AS_OF_REPORTS: ReadonlySet<ReportKey> = new Set([
  'balance-sheet',
  'receivables-aging',
  'payables-aging',
]);

export type LoadedReport =
  | {
      readonly key: 'profit-and-loss';
      readonly dto: ProfitAndLossDto;
      readonly comparison: PeriodComparisonDto | null;
    }
  | { readonly key: 'balance-sheet'; readonly dto: BalanceSheetDto }
  | { readonly key: 'cash-flow'; readonly dto: CashFlowDto }
  | { readonly key: 'trial-balance'; readonly dto: TrialBalanceDto }
  | {
      readonly key: 'general-ledger';
      readonly dto: GeneralLedgerDto | null;
      readonly account: AccountDto | null;
    }
  | { readonly key: 'day-book'; readonly dto: DayBookDto }
  | { readonly key: 'expenses-by-category'; readonly dto: ExpensesByCategoryDto }
  | { readonly key: 'sales-register' | 'purchase-register'; readonly dto: RegisterDto }
  | { readonly key: 'tax-summary'; readonly dto: TaxSummaryDto }
  | { readonly key: 'receivables-aging' | 'payables-aging'; readonly dto: AgingDto };

export interface ReportBundle {
  readonly report: LoadedReport;
  readonly accounts: readonly AccountDto[];
  readonly partyNames: ReadonlyMap<string, string>;
  readonly table: ExportTable;
}

/**
 * Loads one finance report for the URL's parameters, plus what its screen and downloads need
 * (accounts for names, party names) and its flattened export table. `locale` selects the labels:
 * the request's for CSV and the screen, en-IN for PDFs (standard PDF fonts have no Devanagari).
 */
export async function loadReport(
  context: FinanceContext,
  key: ReportKey,
  query: ReportQuery,
  locale?: AppLocale,
): Promise<ReportBundle> {
  const { accounting, actor } = context;
  const ctx = actor.ctx;
  const range = { from: query.range.from, to: query.range.to, branchId: query.branchId };
  const [accountsResult, report] = await Promise.all([
    accounting.queries.listAccounts.execute({ includeInactive: true }, ctx),
    (async (): Promise<LoadedReport> => {
      switch (key) {
        case 'profit-and-loss': {
          const previous = previousRange(query.range);
          const [dto, comparison] = await Promise.all([
            accounting.queries.getProfitAndLoss.execute(range, ctx),
            query.compare
              ? accounting.queries.comparePeriods.execute(
                  { current: query.range, previous, branchId: query.branchId },
                  ctx,
                )
              : Promise.resolve(null),
          ]);
          return {
            key,
            dto: valueOrFail(dto),
            comparison: comparison === null ? null : valueOrFail(comparison),
          };
        }
        case 'balance-sheet':
          return {
            key,
            dto: valueOrFail(
              await accounting.queries.getBalanceSheet.execute(
                { asOf: query.asOf, branchId: query.branchId },
                ctx,
              ),
            ),
          };
        case 'cash-flow':
          return {
            key,
            dto: valueOrFail(await accounting.queries.getCashFlow.execute(range, ctx)),
          };
        case 'trial-balance':
          return {
            key,
            dto: valueOrFail(await accounting.queries.getTrialBalance.execute(range, ctx)),
          };
        case 'general-ledger':
          return {
            key,
            account: null,
            dto:
              query.accountId === null
                ? null
                : valueOrFail(
                    await accounting.queries.getGeneralLedger.execute(
                      { ...range, accountId: query.accountId },
                      ctx,
                    ),
                  ),
          };
        case 'day-book':
          return { key, dto: valueOrFail(await accounting.queries.getDayBook.execute(range, ctx)) };
        case 'expenses-by-category':
          return {
            key,
            dto: valueOrFail(await accounting.queries.getExpensesByCategory.execute(range, ctx)),
          };
        case 'sales-register':
          return {
            key,
            dto: valueOrFail(await accounting.queries.getSalesRegister.execute(range, ctx)),
          };
        case 'purchase-register':
          return {
            key,
            dto: valueOrFail(await accounting.queries.getPurchaseRegister.execute(range, ctx)),
          };
        case 'tax-summary':
          return {
            key,
            dto: valueOrFail(await accounting.queries.getTaxSummary.execute(range, ctx)),
          };
        case 'receivables-aging':
        case 'payables-aging':
          return {
            key,
            dto: valueOrFail(
              await accounting.queries.getAging.execute(
                {
                  partyType: key === 'receivables-aging' ? 'customer' : 'vendor',
                  asOf: query.asOf,
                },
                ctx,
              ),
            ),
          };
      }
    })(),
  ]);
  const accounts = valueOrFail(accountsResult);
  const withAccount: LoadedReport =
    report.key === 'general-ledger'
      ? { ...report, account: accounts.find((account) => account.id === query.accountId) ?? null }
      : report;
  const partyIds =
    report.key === 'receivables-aging' || report.key === 'payables-aging'
      ? report.dto.parties.map((party) => party.partyId)
      : report.key === 'sales-register'
        ? report.dto.rows.flatMap((row) => (row.partyId === null ? [] : [row.partyId]))
        : [];
  const partyType =
    report.key === 'payables-aging' || report.key === 'purchase-register' ? 'vendor' : 'customer';
  const partyNames = await resolvePartyNames(
    context.container,
    ctx,
    partyType,
    partyIds,
    context.can.customerView,
  );
  const labels = await statementLabels(key, query, locale);
  const accountName = (accountId: string) => {
    const account = accounts.find((candidate) => candidate.id === accountId);
    return account ? `${account.code} · ${account.name}` : accountId;
  };
  const partyName = (partyId: string | null) =>
    partyId === null ? '' : (partyNames.get(partyId) ?? shortReference(partyId));
  return {
    report: withAccount,
    accounts,
    partyNames,
    table: exportTableFor(withAccount, { ...labels, accountName, partyName }),
  };
}

type FullLabels = StatementLabels & {
  readonly accountName: (accountId: string) => string;
  readonly partyName: (partyId: string | null) => string;
  readonly accountType: (type: string) => string;
};

function exportTableFor(report: LoadedReport, labels: FullLabels): ExportTable {
  switch (report.key) {
    case 'profit-and-loss':
      return report.comparison
        ? comparisonTable(report.comparison, labels)
        : profitAndLossTable(report.dto, labels);
    case 'balance-sheet':
      return balanceSheetTable(report.dto, labels);
    case 'cash-flow':
      return cashFlowTable(report.dto, labels);
    case 'trial-balance':
      return trialBalanceTable(report.dto, labels);
    case 'general-ledger':
      return report.dto
        ? generalLedgerTable(report.dto, {
            ...labels,
            subtitle: report.account
              ? `${report.account.code} · ${report.account.name} · ${labels.subtitle}`
              : labels.subtitle,
          })
        : { title: labels.title, subtitle: labels.subtitle, columns: [], rows: [], totals: null };
    case 'day-book':
      return dayBookTable(report.dto, labels);
    case 'expenses-by-category':
      return expensesTable(report.dto, labels);
    case 'sales-register':
    case 'purchase-register':
      return registerTable(report.dto, labels);
    case 'tax-summary':
      return taxSummaryTable(report.dto, labels);
    case 'receivables-aging':
    case 'payables-aging':
      return agingTable(report.dto, {
        ...labels,
        partyName: (partyId: string) => labels.partyName(partyId),
      });
  }
}

/** Translated titles, column and row names for a report, in `locale` (the request's by default). */
export async function statementLabels(
  key: ReportKey,
  query: ReportQuery,
  locale?: AppLocale,
): Promise<Omit<FullLabels, 'accountName' | 'partyName'>> {
  const [t, ledger, tTypes] = await Promise.all([
    locale
      ? getTranslations({ locale, namespace: 'dashboard.reports' })
      : getTranslations('dashboard.reports'),
    getLedgerLabels(locale),
    locale
      ? getTranslations({ locale, namespace: 'dashboard.accounting.typeSingular' })
      : getTranslations('dashboard.accounting.typeSingular'),
  ]);
  const period = AS_OF_REPORTS.has(key)
    ? t('subtitles.asOf', { date: query.asOf })
    : t('subtitles.range', { from: query.range.from, to: query.range.to });
  const scope = query.branchName ?? t('consolidated');
  return {
    title: t(`titles.${key}`),
    subtitle: `${period} · ${scope}`,
    column: (column: StatementColumnKey) => t(`columns.${column}`),
    row: (row: StatementRowKey, values?: Readonly<Record<string, string>>) =>
      row === 'sectionTotal'
        ? t('rows.sectionTotal', { group: values?.group ?? '' })
        : t(`rows.${row}`),
    group: ledger.group,
    source: ledger.source,
    accountType: (type: string) => (isAccountType(type) ? tTypes(type) : type),
  };
}

const ACCOUNT_TYPE_KEYS = ['asset', 'liability', 'equity', 'income', 'expense'] as const;

function isAccountType(value: string): value is (typeof ACCOUNT_TYPE_KEYS)[number] {
  return (ACCOUNT_TYPE_KEYS as readonly string[]).includes(value);
}
