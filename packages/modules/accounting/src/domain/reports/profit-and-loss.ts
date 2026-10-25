import { Money } from '@pravah/kernel';
import {
  groupLines,
  naturalBalance,
  type AccountBalanceRow,
  type AccountRef,
  type ReportSection,
} from './types';

export interface ProfitAndLoss {
  readonly income: readonly ReportSection[];
  readonly expenses: readonly ReportSection[];
  readonly totalIncome: Money;
  readonly totalExpenses: Money;
  /** Income minus expenses; negative is a loss. */
  readonly netProfit: Money;
}

/** Period P&L: movement within the range only (opening balances are previous periods' results). */
export function buildProfitAndLoss(
  accounts: readonly AccountRef[],
  balances: readonly AccountBalanceRow[],
  currency: string,
): ProfitAndLoss {
  const byAccount = new Map(balances.map((b) => [b.accountId, b]));
  const income = [];
  const expenses = [];
  for (const account of accounts) {
    if (account.type !== 'income' && account.type !== 'expense') continue;
    const b = byAccount.get(account.id);
    if (!b) continue;
    const amount = naturalBalance(account.type, b.debit, b.credit);
    if (amount.isZero()) continue;
    const line = {
      accountId: account.id,
      code: account.code,
      name: account.name,
      groupKey: account.groupKey,
      amount,
    };
    if (account.type === 'income') income.push(line);
    else expenses.push(line);
  }
  const incomeSections = groupLines(income, currency);
  const expenseSections = groupLines(expenses, currency);
  const totalIncome = Money.sum(
    incomeSections.map((s) => s.total),
    currency,
  );
  const totalExpenses = Money.sum(
    expenseSections.map((s) => s.total),
    currency,
  );
  return {
    income: incomeSections,
    expenses: expenseSections,
    totalIncome,
    totalExpenses,
    netProfit: totalIncome.subtract(totalExpenses),
  };
}
