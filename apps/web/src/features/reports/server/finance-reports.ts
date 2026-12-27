import 'server-only';
import { IsoDateSchema, type AccountingModule } from '@pravah/accounting';
import { Money, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  defineReport,
  reportTable,
  type ReportDefinition,
  type ReportTable,
} from '@pravah/reporting';
import { z } from 'zod';
import { type ReportKey } from '@/features/accounting/shared/paths';
import { type ExportCell, type ExportTable } from '../model/export-table';
import {
  balanceSheetTable,
  cashFlowTable,
  dayBookTable,
  expensesTable,
  generalLedgerTable,
  profitAndLossTable,
  registerTable,
  taxSummaryTable,
  trialBalanceTable,
} from '../model/statements';
import { statementLabels, type ReportQuery } from './report-loaders';

/**
 * Accounting's reports registered in reporting's report center, so they are listed with every
 * other report, saved as filters and scheduled for email delivery. Each definition runs the
 * accounting query as the member and flattens it with the same builders the downloads use.
 */
export const FINANCE_REPORT_IDS: Readonly<Record<string, ReportKey>> = {
  'accounting.profit-and-loss': 'profit-and-loss',
  'accounting.balance-sheet': 'balance-sheet',
  'accounting.cash-flow': 'cash-flow',
  'accounting.trial-balance': 'trial-balance',
  'accounting.general-ledger': 'general-ledger',
  'accounting.day-book': 'day-book',
  'accounting.expenses-by-category': 'expenses-by-category',
  'accounting.sales-register': 'sales-register',
  'accounting.purchase-register': 'purchase-register',
  'tax.gst-summary': 'tax-summary',
};

const RangeParams = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  branchId: z.uuid().nullish(),
});
const AsOfParams = z.object({ asOf: IsoDateSchema, branchId: z.uuid().nullish() });
const LedgerParams = RangeParams.extend({ accountId: z.uuid() });

/** A flattened table as reporting's `ReportTable` (money cells become kernel `Money`). */
export function toReportTable(table: ExportTable): ReportTable {
  const cell = (value: ExportCell) =>
    value === null ? null : typeof value === 'string' ? value : Money.fromJSON(value);
  const row = (values: Readonly<Record<string, ExportCell>>) =>
    Object.fromEntries(
      table.columns.map((column) => [column.key, cell(values[column.key] ?? null)]),
    );
  return reportTable(
    table.columns.map((column) => ({
      key: column.key,
      label: column.label,
      type: column.kind === 'money' ? 'money' : 'text',
    })),
    table.rows.map(row),
    table.totals === null ? null : row(table.totals),
  );
}

function rangeQuery(params: {
  from: string;
  to: string;
  branchId?: string | null | undefined;
}): ReportQuery {
  return {
    range: { from: params.from, to: params.to },
    asOf: params.to,
    branchId: params.branchId ?? null,
    branchName: null,
    accountId: null,
    compare: false,
  };
}

async function accountNames(accounting: AccountingModule, ctx: ActorContext) {
  const accounts = await accounting.queries.listAccounts.execute({ includeInactive: true }, ctx);
  const byId = new Map(
    (accounts.ok ? accounts.value : []).map((a) => [a.id, `${a.code} · ${a.name}`]),
  );
  return (accountId: string) => byId.get(accountId) ?? accountId;
}

/** Runs a query and maps its value, keeping its failure as is. */
async function mapResult<T>(
  result: AsyncResult<T>,
  toTable: (value: T) => Promise<ExportTable> | ExportTable,
): AsyncResult<ReportTable> {
  const resolved = await result;
  if (!resolved.ok) return resolved;
  return { ok: true, value: toReportTable(await toTable(resolved.value)) };
}

export function financeReportDefinitions(
  accounting: AccountingModule,
): readonly ReportDefinition[] {
  const queries = accounting.queries;
  const ledgerView = 'ledger.view';
  return [
    defineReport({
      id: 'accounting.profit-and-loss',
      category: 'accounting',
      title: 'Profit and loss',
      description: 'Income and expenses by group with the net profit for a period.',
      parametersSchema: RangeParams,
      requiredPermission: ledgerView,
      run: (params, ctx) =>
        mapResult(
          queries.getProfitAndLoss.execute({ ...params, branchId: params.branchId ?? null }, ctx),
          async (dto) =>
            profitAndLossTable(dto, await statementLabels('profit-and-loss', rangeQuery(params))),
        ),
    }),
    defineReport({
      id: 'accounting.balance-sheet',
      category: 'accounting',
      title: 'Balance sheet',
      description: 'Assets, liabilities and equity on a date.',
      parametersSchema: AsOfParams,
      requiredPermission: ledgerView,
      run: (params, ctx) =>
        mapResult(
          queries.getBalanceSheet.execute(
            { asOf: params.asOf, branchId: params.branchId ?? null },
            ctx,
          ),
          async (dto) =>
            balanceSheetTable(
              dto,
              await statementLabels('balance-sheet', {
                ...rangeQuery({ from: params.asOf, to: params.asOf }),
                asOf: params.asOf,
              }),
            ),
        ),
    }),
    defineReport({
      id: 'accounting.cash-flow',
      category: 'accounting',
      title: 'Cash flow',
      description: 'Operating, investing and financing cash flows (indirect method).',
      parametersSchema: RangeParams,
      requiredPermission: ledgerView,
      run: (params, ctx) =>
        mapResult(
          queries.getCashFlow.execute({ ...params, branchId: params.branchId ?? null }, ctx),
          async (dto) => cashFlowTable(dto, await statementLabels('cash-flow', rangeQuery(params))),
        ),
    }),
    defineReport({
      id: 'accounting.trial-balance',
      category: 'accounting',
      title: 'Trial balance',
      description: 'Opening, movement and closing balance of every account.',
      parametersSchema: RangeParams,
      requiredPermission: ledgerView,
      run: (params, ctx) =>
        mapResult(
          queries.getTrialBalance.execute({ ...params, branchId: params.branchId ?? null }, ctx),
          async (dto) =>
            trialBalanceTable(dto, await statementLabels('trial-balance', rangeQuery(params))),
        ),
    }),
    defineReport({
      id: 'accounting.general-ledger',
      category: 'accounting',
      title: 'General ledger',
      description: 'Every entry of one account with its running balance.',
      parametersSchema: LedgerParams,
      requiredPermission: ledgerView,
      run: (params, ctx) =>
        mapResult(
          queries.getGeneralLedger.execute({ ...params, branchId: params.branchId ?? null }, ctx),
          async (dto) =>
            generalLedgerTable(dto, await statementLabels('general-ledger', rangeQuery(params))),
        ),
    }),
    defineReport({
      id: 'accounting.day-book',
      category: 'accounting',
      title: 'Day book',
      description: 'Every journal of a period, day by day, with its lines.',
      parametersSchema: RangeParams,
      requiredPermission: ledgerView,
      run: async (params, ctx) => {
        const name = await accountNames(accounting, ctx);
        return mapResult(
          queries.getDayBook.execute({ ...params, branchId: params.branchId ?? null }, ctx),
          async (dto) =>
            dayBookTable(dto, {
              ...(await statementLabels('day-book', rangeQuery(params))),
              accountName: name,
            }),
        );
      },
    }),
    defineReport({
      id: 'accounting.expenses-by-category',
      category: 'accounting',
      title: 'Expenses by category',
      description: 'Expense accounts grouped by category for a period.',
      parametersSchema: RangeParams,
      requiredPermission: ledgerView,
      run: (params, ctx) =>
        mapResult(
          queries.getExpensesByCategory.execute(
            { ...params, branchId: params.branchId ?? null },
            ctx,
          ),
          async (dto) =>
            expensesTable(dto, await statementLabels('expenses-by-category', rangeQuery(params))),
        ),
    }),
    ...(['sales', 'purchase'] as const).map((kind) =>
      defineReport({
        id: `accounting.${kind}-register`,
        category: kind === 'sales' ? 'sales' : 'accounting',
        title: kind === 'sales' ? 'Sales register' : 'Purchase register',
        description:
          kind === 'sales'
            ? 'Invoices and credit notes with taxable value and tax.'
            : 'Vendor bills and expenses with taxable value and input tax.',
        parametersSchema: RangeParams,
        requiredPermission: ledgerView,
        run: (params, ctx) => {
          const query = kind === 'sales' ? queries.getSalesRegister : queries.getPurchaseRegister;
          return mapResult(
            query.execute({ ...params, branchId: params.branchId ?? null }, ctx),
            async (dto) =>
              registerTable(dto, {
                ...(await statementLabels(`${kind}-register`, rangeQuery(params))),
                partyName: (partyId) => partyId ?? '',
              }),
          );
        },
      }),
    ),
    defineReport({
      id: 'tax.gst-summary',
      category: 'tax',
      title: 'GST summary',
      description: 'Output and input GST by type and rate, with the net payable.',
      parametersSchema: RangeParams,
      requiredPermission: ledgerView,
      run: (params, ctx) =>
        mapResult(
          queries.getTaxSummary.execute({ ...params, branchId: params.branchId ?? null }, ctx),
          async (dto) =>
            taxSummaryTable(dto, await statementLabels('tax-summary', rangeQuery(params))),
        ),
    }),
  ];
}
