import { Money } from '@pravah/kernel';
import { type Budget, type MonthKey } from '../budget';
import { type AccountId } from '../ids';
import { type ProfitAndLoss } from './profit-and-loss';
import {
  groupLines,
  naturalBalance,
  type AccountBalanceRow,
  type AccountRef,
  type MonthlyMovementRow,
  type ReportSection,
} from './types';

export interface ComparisonLine {
  readonly accountId: AccountId;
  readonly code: string;
  readonly name: string;
  readonly current: Money;
  readonly previous: Money;
  readonly change: Money;
  /** Basis points of change versus the previous value; null when the previous value is zero. */
  readonly changeBasisPoints: bigint | null;
}

export interface PeriodComparison {
  readonly income: readonly ComparisonLine[];
  readonly expenses: readonly ComparisonLine[];
  readonly netProfit: { readonly current: Money; readonly previous: Money; readonly change: Money };
}

function changeBp(current: Money, previous: Money): bigint | null {
  if (previous.isZero()) return null;
  const diff = current.subtract(previous).amount * 10_000n;
  const base = previous.amount < 0n ? -previous.amount : previous.amount;
  return diff / base;
}

function compareSections(
  current: readonly ReportSection[],
  previous: readonly ReportSection[],
  currency: string,
): ComparisonLine[] {
  const prev = new Map<AccountId, Money>();
  for (const section of previous)
    for (const line of section.lines) prev.set(line.accountId, line.amount);
  const out = new Map<AccountId, ComparisonLine>();
  for (const section of current) {
    for (const line of section.lines) {
      const p = prev.get(line.accountId) ?? Money.zero(currency);
      out.set(line.accountId, {
        accountId: line.accountId,
        code: line.code,
        name: line.name,
        current: line.amount,
        previous: p,
        change: line.amount.subtract(p),
        changeBasisPoints: changeBp(line.amount, p),
      });
      prev.delete(line.accountId);
    }
  }
  for (const section of previous) {
    for (const line of section.lines) {
      if (!prev.has(line.accountId)) continue;
      const zero = Money.zero(currency);
      out.set(line.accountId, {
        accountId: line.accountId,
        code: line.code,
        name: line.name,
        current: zero,
        previous: line.amount,
        change: zero.subtract(line.amount),
        changeBasisPoints: changeBp(zero, line.amount),
      });
    }
  }
  return [...out.values()].sort((a, b) => a.code.localeCompare(b.code));
}

export function comparePeriods(
  current: ProfitAndLoss,
  previous: ProfitAndLoss,
  currency: string,
): PeriodComparison {
  return {
    income: compareSections(current.income, previous.income, currency),
    expenses: compareSections(current.expenses, previous.expenses, currency),
    netProfit: {
      current: current.netProfit,
      previous: previous.netProfit,
      change: current.netProfit.subtract(previous.netProfit),
    },
  };
}

export interface BudgetVsActualMonth {
  readonly month: MonthKey;
  readonly budget: Money;
  readonly actual: Money;
  readonly variance: Money;
}

export interface BudgetVsActualRow {
  readonly accountId: AccountId;
  readonly code: string;
  readonly name: string;
  readonly months: readonly BudgetVsActualMonth[];
  readonly budget: Money;
  readonly actual: Money;
  /** actual minus budget: positive means over budget for expenses, ahead of budget for income. */
  readonly variance: Money;
}

/** Actuals are the natural-sign movement of each budgeted account per month. */
export function buildBudgetVsActual(
  budgets: readonly Budget[],
  movements: readonly MonthlyMovementRow[],
  accounts: readonly AccountRef[],
  months: readonly MonthKey[],
  currency: string,
): readonly BudgetVsActualRow[] {
  const byAccount = new Map(accounts.map((a) => [a.id, a]));
  const actuals = new Map<string, Money>();
  for (const row of movements) {
    const account = byAccount.get(row.accountId);
    if (!account) continue;
    const key = `${row.accountId}|${row.month}`;
    const prior = actuals.get(key) ?? Money.zero(currency);
    actuals.set(key, prior.add(naturalBalance(account.type, row.debit, row.credit)));
  }
  const rows: BudgetVsActualRow[] = [];
  for (const budget of budgets) {
    const account = byAccount.get(budget.accountId);
    if (!account) continue;
    const monthRows = months.map((month) => {
      const b = budget.periodAmounts.get(month) ?? Money.zero(currency);
      const a = actuals.get(`${budget.accountId}|${month}`) ?? Money.zero(currency);
      return { month, budget: b, actual: a, variance: a.subtract(b) };
    });
    const totalBudget = Money.sum(
      monthRows.map((m) => m.budget),
      currency,
    );
    const totalActual = Money.sum(
      monthRows.map((m) => m.actual),
      currency,
    );
    rows.push({
      accountId: budget.accountId,
      code: account.code,
      name: account.name,
      months: monthRows,
      budget: totalBudget,
      actual: totalActual,
      variance: totalActual.subtract(totalBudget),
    });
  }
  return rows.sort((a, b) => a.code.localeCompare(b.code));
}

export interface ExpensesByCategory {
  readonly sections: readonly ReportSection[];
  readonly total: Money;
}

export function buildExpensesByCategory(
  accounts: readonly AccountRef[],
  balances: readonly AccountBalanceRow[],
  currency: string,
): ExpensesByCategory {
  const byAccount = new Map(balances.map((b) => [b.accountId, b]));
  const lines = [];
  for (const account of accounts) {
    if (account.type !== 'expense') continue;
    const b = byAccount.get(account.id);
    if (!b) continue;
    const amount = naturalBalance('expense', b.debit, b.credit);
    if (amount.isZero()) continue;
    lines.push({
      accountId: account.id,
      code: account.code,
      name: account.name,
      groupKey: account.groupKey,
      amount,
    });
  }
  const sections = groupLines(lines, currency);
  return {
    sections,
    total: Money.sum(
      sections.map((s) => s.total),
      currency,
    ),
  };
}
