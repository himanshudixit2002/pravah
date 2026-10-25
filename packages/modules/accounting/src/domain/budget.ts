import { Money, err, ok, type BranchId, type OrganizationId, type Result } from '@pravah/kernel';
import { addMonths, startOfMonth, type IsoDate } from './dates';
import { AccountingErrors } from './errors';
import { type AccountId, type BudgetId, type FiscalYearId } from './ids';

/** Month key `YYYY-MM`; budgets are set per calendar month of the fiscal year. */
export type MonthKey = string;
export const MONTH_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface Budget {
  readonly id: BudgetId;
  readonly organizationId: OrganizationId;
  readonly fiscalYearId: FiscalYearId;
  readonly accountId: AccountId;
  readonly branchId: BranchId | null;
  readonly currency: string;
  /** Amount per month; months without an entry budget zero. */
  readonly periodAmounts: ReadonlyMap<MonthKey, Money>;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export function validateBudgetAmounts(
  entries: readonly { readonly month: string; readonly amount: Money }[],
  currency: string,
): Result<ReadonlyMap<MonthKey, Money>> {
  const out = new Map<MonthKey, Money>();
  for (const entry of entries) {
    if (!MONTH_KEY_PATTERN.test(entry.month))
      return err(AccountingErrors.BudgetInvalid({ field: 'month', value: entry.month }));
    if (entry.amount.currency.code !== currency.toUpperCase())
      return err(AccountingErrors.BudgetInvalid({ field: 'currency', month: entry.month }));
    if (entry.amount.isNegative())
      return err(AccountingErrors.BudgetInvalid({ field: 'amount', month: entry.month }));
    if (out.has(entry.month))
      return err(AccountingErrors.BudgetInvalid({ field: 'month', duplicate: entry.month }));
    out.set(entry.month, entry.amount);
  }
  return ok(out);
}

export function budgetTotal(budget: Budget): Money {
  return Money.sum([...budget.periodAmounts.values()], budget.currency);
}

/** Month keys from the month of `start` to the month of `end`, both included. */
export function monthsOfRange(start: IsoDate, end: IsoDate): MonthKey[] {
  const months: MonthKey[] = [];
  for (let cursor = startOfMonth(start); cursor <= end; cursor = addMonths(cursor, 1)) {
    months.push(cursor.slice(0, 7));
  }
  return months;
}
