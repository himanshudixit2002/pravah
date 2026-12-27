import {
  type AgingDto,
  type BalanceSheetDto,
  type CashFlowDto,
  type DayBookDto,
  type ExpensesByCategoryDto,
  type GeneralLedgerDto,
  type PeriodComparisonDto,
  type ProfitAndLossDto,
  type RegisterDto,
  type ReportSectionDto,
  type TaxSummaryDto,
  type TrialBalanceDto,
} from '@pravah/accounting';
import { type MoneyJson } from '@pravah/kernel';
import { type ExportCell, type ExportColumn, type ExportTable } from './export-table';

/**
 * Every finance report as an `ExportTable`: the rows the CSV and PDF downloads contain and the
 * report center's registry returns. Screens render the DTOs directly (sections, drill-down
 * links); these builders flatten the same DTOs, so a download always matches the screen.
 */
export interface StatementLabels {
  readonly title: string;
  readonly subtitle: string;
  readonly column: (key: StatementColumnKey) => string;
  readonly row: (key: StatementRowKey, values?: Readonly<Record<string, string>>) => string;
  readonly group: (groupKey: string) => string;
  readonly source: (sourceType: string | null) => string;
}

export type StatementColumnKey =
  | 'section'
  | 'code'
  | 'account'
  | 'amount'
  | 'type'
  | 'openingDebit'
  | 'openingCredit'
  | 'debit'
  | 'credit'
  | 'closingDebit'
  | 'closingCredit'
  | 'date'
  | 'number'
  | 'narration'
  | 'source'
  | 'balance'
  | 'party'
  | 'taxable'
  | 'tax'
  | 'total'
  | 'status'
  | 'direction'
  | 'taxType'
  | 'rate'
  | 'current'
  | 'days31to60'
  | 'days61to90'
  | 'over90'
  | 'previous'
  | 'change'
  | 'changePercent';

export type StatementRowKey =
  | 'income'
  | 'expenses'
  | 'totalIncome'
  | 'totalExpenses'
  | 'netProfit'
  | 'sectionTotal'
  | 'assets'
  | 'liabilities'
  | 'equity'
  | 'currentEarnings'
  | 'totalAssets'
  | 'totalLiabilities'
  | 'totalEquity'
  | 'liabilitiesAndEquity'
  | 'depreciation'
  | 'workingCapital'
  | 'operating'
  | 'investing'
  | 'financing'
  | 'netChange'
  | 'openingCash'
  | 'closingCash'
  | 'openingBalance'
  | 'closingBalance'
  | 'totals'
  | 'voided'
  | 'output'
  | 'input'
  | 'netPayable';

const text = (key: string, label: string): ExportColumn => ({ key, label, kind: 'text' });
const money = (key: string, label: string): ExportColumn => ({ key, label, kind: 'money' });

function sectionRows(
  sections: readonly ReportSectionDto[],
  labels: StatementLabels,
): Record<string, ExportCell>[] {
  return sections.flatMap((section) => {
    const group = labels.group(section.groupKey);
    return [
      ...section.lines.map((line) => ({
        section: group,
        code: line.code,
        account: line.name,
        amount: line.amount,
      })),
      {
        section: group,
        code: '',
        account: labels.row('sectionTotal', { group }),
        amount: section.total,
      },
    ];
  });
}

function sectionColumns(labels: StatementLabels): ExportColumn[] {
  return [
    { ...text('section', labels.column('section')), weight: 1.3 },
    { ...text('code', labels.column('code')), weight: 0.6 },
    { ...text('account', labels.column('account')), weight: 2, wrap: true },
    money('amount', labels.column('amount')),
  ];
}

const line = (account: string, amount: MoneyJson): Record<string, ExportCell> => ({
  section: '',
  code: '',
  account,
  amount,
});

export function profitAndLossTable(report: ProfitAndLossDto, labels: StatementLabels): ExportTable {
  return {
    title: labels.title,
    subtitle: labels.subtitle,
    columns: sectionColumns(labels),
    rows: [
      ...sectionRows(report.income, labels),
      line(labels.row('totalIncome'), report.totalIncome),
      ...sectionRows(report.expenses, labels),
      line(labels.row('totalExpenses'), report.totalExpenses),
    ],
    totals: line(labels.row('netProfit'), report.netProfit),
  };
}

export function balanceSheetTable(report: BalanceSheetDto, labels: StatementLabels): ExportTable {
  return {
    title: labels.title,
    subtitle: labels.subtitle,
    columns: sectionColumns(labels),
    rows: [
      ...sectionRows(report.assets, labels),
      line(labels.row('totalAssets'), report.totalAssets),
      ...sectionRows(report.liabilities, labels),
      line(labels.row('totalLiabilities'), report.totalLiabilities),
      ...sectionRows(report.equity, labels),
      line(labels.row('currentEarnings'), report.currentEarnings),
      line(labels.row('totalEquity'), report.totalEquity),
    ],
    totals: line(labels.row('liabilitiesAndEquity'), {
      amount: (
        BigInt(report.totalLiabilities.amount) + BigInt(report.totalEquity.amount)
      ).toString(),
      currency: report.totalLiabilities.currency,
    }),
  };
}

export function cashFlowTable(report: CashFlowDto, labels: StatementLabels): ExportTable {
  const lines = (section: CashFlowDto['workingCapital'], group: string) =>
    section.lines.map((entry) => ({
      section: group,
      code: entry.code,
      account: entry.name,
      amount: entry.amount,
    }));
  const operating = labels.row('operating');
  const investing = labels.row('investing');
  const financing = labels.row('financing');
  return {
    title: labels.title,
    subtitle: labels.subtitle,
    columns: sectionColumns(labels),
    rows: [
      { section: operating, code: '', account: labels.row('netProfit'), amount: report.netProfit },
      {
        section: operating,
        code: '',
        account: labels.row('depreciation'),
        amount: report.depreciation,
      },
      ...lines(report.workingCapital, operating),
      line(labels.row('sectionTotal', { group: operating }), report.operating),
      ...lines(report.investing, investing),
      line(labels.row('sectionTotal', { group: investing }), report.investing.total),
      ...lines(report.financing, financing),
      line(labels.row('sectionTotal', { group: financing }), report.financing.total),
      line(labels.row('netChange'), report.netChange),
      line(labels.row('openingCash'), report.openingCash),
    ],
    totals: line(labels.row('closingCash'), report.closingCash),
  };
}

export function trialBalanceTable(
  report: TrialBalanceDto,
  labels: StatementLabels & { readonly accountType: (type: string) => string },
): ExportTable {
  return {
    title: labels.title,
    subtitle: labels.subtitle,
    columns: [
      { ...text('code', labels.column('code')), weight: 0.6 },
      { ...text('account', labels.column('account')), weight: 1.8, wrap: true },
      { ...text('type', labels.column('type')), weight: 0.8 },
      money('openingDebit', labels.column('openingDebit')),
      money('openingCredit', labels.column('openingCredit')),
      money('debit', labels.column('debit')),
      money('credit', labels.column('credit')),
      money('closingDebit', labels.column('closingDebit')),
      money('closingCredit', labels.column('closingCredit')),
    ],
    rows: report.rows.map((row) => ({
      code: row.code,
      account: row.name,
      type: labels.accountType(row.type),
      openingDebit: row.openingDebit,
      openingCredit: row.openingCredit,
      debit: row.debit,
      credit: row.credit,
      closingDebit: row.closingDebit,
      closingCredit: row.closingCredit,
    })),
    totals: { code: '', account: labels.row('totals'), type: '', ...report.totals },
  };
}

export function generalLedgerTable(report: GeneralLedgerDto, labels: StatementLabels): ExportTable {
  return {
    title: labels.title,
    subtitle: labels.subtitle,
    columns: [
      { ...text('date', labels.column('date')), weight: 0.8 },
      { ...text('number', labels.column('number')), weight: 1 },
      { ...text('narration', labels.column('narration')), weight: 2.2, wrap: true },
      { ...text('source', labels.column('source')), weight: 1 },
      money('debit', labels.column('debit')),
      money('credit', labels.column('credit')),
      money('balance', labels.column('balance')),
    ],
    rows: [
      {
        date: report.from,
        number: '',
        narration: labels.row('openingBalance'),
        source: '',
        debit: null,
        credit: null,
        balance: report.openingBalance,
      },
      ...report.lines.map(({ entry, runningBalance }) => ({
        date: entry.journalDate,
        number: entry.journalNumber ?? '',
        narration: entry.lineNarration ?? entry.narration,
        source: labels.source(entry.sourceType),
        debit: entry.debit.amount === '0' ? null : entry.debit,
        credit: entry.credit.amount === '0' ? null : entry.credit,
        balance: runningBalance,
      })),
    ],
    totals: {
      date: '',
      number: '',
      narration: labels.row('closingBalance'),
      source: '',
      debit: report.totalDebit,
      credit: report.totalCredit,
      balance: report.closingBalance,
    },
  };
}

export function dayBookTable(
  report: DayBookDto,
  labels: StatementLabels & { readonly accountName: (accountId: string) => string },
): ExportTable {
  return {
    title: labels.title,
    subtitle: labels.subtitle,
    columns: [
      { ...text('date', labels.column('date')), weight: 0.8 },
      { ...text('number', labels.column('number')), weight: 1 },
      { ...text('narration', labels.column('narration')), weight: 1.8, wrap: true },
      { ...text('account', labels.column('account')), weight: 1.6, wrap: true },
      money('debit', labels.column('debit')),
      money('credit', labels.column('credit')),
    ],
    rows: report.days.flatMap((day) =>
      day.journals.flatMap((journal) =>
        journal.lines.map((entry, index) => ({
          date: index === 0 ? journal.journalDate : '',
          number: index === 0 ? (journal.journalNumber ?? '') : '',
          narration: index === 0 ? journal.narration : '',
          account: labels.accountName(entry.accountId),
          debit: entry.debit.amount === '0' ? null : entry.debit,
          credit: entry.credit.amount === '0' ? null : entry.credit,
        })),
      ),
    ),
    totals: null,
  };
}

export function registerTable(
  report: RegisterDto,
  labels: StatementLabels & { readonly partyName: (partyId: string | null) => string },
): ExportTable {
  return {
    title: labels.title,
    subtitle: labels.subtitle,
    columns: [
      { ...text('date', labels.column('date')), weight: 0.8 },
      { ...text('number', labels.column('number')), weight: 1 },
      { ...text('party', labels.column('party')), weight: 1.4, wrap: true },
      { ...text('narration', labels.column('narration')), weight: 1.8, wrap: true },
      money('taxable', labels.column('taxable')),
      money('tax', labels.column('tax')),
      money('total', labels.column('total')),
      { ...text('status', labels.column('status')), weight: 0.7 },
    ],
    rows: report.rows.map((row) => ({
      date: row.journalDate,
      number: row.journalNumber ?? '',
      party: labels.partyName(row.partyId),
      narration: row.narration,
      taxable: row.taxable,
      tax: row.tax,
      total: row.total,
      status: row.isReversed ? labels.row('voided') : '',
    })),
    totals: {
      date: '',
      number: '',
      party: '',
      narration: labels.row('totals'),
      taxable: report.taxable,
      tax: report.tax,
      total: report.total,
      status: '',
    },
  };
}

export function taxSummaryTable(report: TaxSummaryDto, labels: StatementLabels): ExportTable {
  return {
    title: labels.title,
    subtitle: labels.subtitle,
    columns: [
      text('direction', labels.column('direction')),
      text('taxType', labels.column('taxType')),
      text('rate', labels.column('rate')),
      money('amount', labels.column('amount')),
    ],
    rows: [
      ...report.rows.map((row) => ({
        direction: labels.row(row.direction),
        taxType: row.taxType ?? '',
        rate: row.rateBasisPoints === null ? '' : `${formatBasisPoints(row.rateBasisPoints)}%`,
        amount: row.amount,
      })),
      { direction: labels.row('output'), taxType: '', rate: '', amount: report.output },
      { direction: labels.row('input'), taxType: '', rate: '', amount: report.input },
    ],
    totals: {
      direction: labels.row('netPayable'),
      taxType: '',
      rate: '',
      amount: report.netPayable,
    },
  };
}

export function expensesTable(report: ExpensesByCategoryDto, labels: StatementLabels): ExportTable {
  return {
    title: labels.title,
    subtitle: labels.subtitle,
    columns: sectionColumns(labels),
    rows: sectionRows(report.sections, labels),
    totals: line(labels.row('totalExpenses'), report.total),
  };
}

export function agingTable(
  report: AgingDto,
  labels: StatementLabels & { readonly partyName: (partyId: string) => string },
): ExportTable {
  return {
    title: labels.title,
    subtitle: labels.subtitle,
    columns: [
      { ...text('party', labels.column('party')), weight: 2, wrap: true },
      money('current', labels.column('current')),
      money('days31to60', labels.column('days31to60')),
      money('days61to90', labels.column('days61to90')),
      money('over90', labels.column('over90')),
      money('total', labels.column('total')),
    ],
    rows: report.parties.map((party) => ({
      party: labels.partyName(party.partyId),
      ...party.buckets,
      total: party.total,
    })),
    totals: { party: labels.row('totals'), ...report.buckets, total: report.total },
  };
}

export function comparisonTable(report: PeriodComparisonDto, labels: StatementLabels): ExportTable {
  const rows = (lines: PeriodComparisonDto['income'], group: string) =>
    lines.map((entry) => ({
      section: group,
      code: entry.code,
      account: entry.name,
      current: entry.current,
      previous: entry.previous,
      change: entry.change,
      changePercent:
        entry.changeBasisPoints === null ? '' : `${formatBasisPoints(entry.changeBasisPoints)}%`,
    }));
  return {
    title: labels.title,
    subtitle: labels.subtitle,
    columns: [
      { ...text('section', labels.column('section')), weight: 1 },
      { ...text('code', labels.column('code')), weight: 0.6 },
      { ...text('account', labels.column('account')), weight: 1.8, wrap: true },
      money('current', labels.column('current')),
      money('previous', labels.column('previous')),
      money('change', labels.column('change')),
      text('changePercent', labels.column('changePercent')),
    ],
    rows: [
      ...rows(report.income, labels.row('income')),
      ...rows(report.expenses, labels.row('expenses')),
    ],
    totals: {
      section: '',
      code: '',
      account: labels.row('netProfit'),
      current: report.netProfit.current,
      previous: report.netProfit.previous,
      change: report.netProfit.change,
      changePercent: '',
    },
  };
}

/** Basis points as a percentage with up to two decimals: 1250 → "12.5", -375 → "-3.75". */
export function formatBasisPoints(basisPoints: string): string {
  const value = BigInt(basisPoints);
  const negative = value < 0n;
  const magnitude = negative ? -value : value;
  const whole = magnitude / 100n;
  const fraction = (magnitude % 100n).toString().padStart(2, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}
