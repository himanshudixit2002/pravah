import 'server-only';
import { valueOrFail } from '@/features/accounting/server/results';
import { type FinanceContext } from '@/features/accounting/server/scope';
import { fiscalYearOf, isIsoDate, readRange } from '@/features/accounting/shared/dates';
import { type ReportQuery } from './report-loaders';

export type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

export const one = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ReportScope {
  readonly query: ReportQuery;
  readonly branches: readonly { readonly id: string; readonly name: string }[];
  /** "All branches" is allowed: one branch, or the plan includes consolidation. */
  readonly canConsolidate: boolean;
}

/**
 * A report's parameters from the URL with safe defaults: this financial year to date, today for
 * as-of reports, and every branch (consolidated) unless the plan limits a multi-branch business
 * to one branch at a time, when the default branch is used.
 */
export async function readReportScope(
  context: FinanceContext,
  search: SearchParams,
): Promise<ReportScope> {
  const branches = valueOrFail(
    await context.container.organizations.queries.listBranches.execute(context.actor.ctx),
  ).map((branch) => ({ id: branch.id, name: branch.name, isDefault: branch.isDefault }));
  const canConsolidate = branches.length <= 1 || context.features.multi_branch_consolidation;
  const requested = one(search.branch);
  const chosen = branches.find((branch) => branch.id === requested);
  const fallback = canConsolidate
    ? null
    : (branches.find((branch) => branch.isDefault) ?? branches[0] ?? null);
  const branch = chosen ?? fallback;
  const year = fiscalYearOf(context.today, context.fiscalYearStartMonth);
  const asOf = one(search.asOf);
  const account = one(search.account);
  return {
    query: {
      range: readRange(
        { from: one(search.from), to: one(search.to) },
        { from: year.from, to: context.today },
      ),
      asOf: isIsoDate(asOf) ? asOf : context.today,
      branchId: branch?.id ?? null,
      branchName: branch?.name ?? null,
      accountId: account !== undefined && UUID.test(account) ? account : null,
      compare: one(search.compare) === '1',
    },
    branches: branches.map((candidate) => ({ id: candidate.id, name: candidate.name })),
    canConsolidate,
  };
}

/** The URL parameters that reproduce a report scope (for exports and links). */
export function scopeQuery(query: ReportQuery): Record<string, string | null> {
  return {
    from: query.range.from,
    to: query.range.to,
    asOf: query.asOf,
    branch: query.branchId,
    account: query.accountId,
    compare: query.compare ? '1' : null,
  };
}
