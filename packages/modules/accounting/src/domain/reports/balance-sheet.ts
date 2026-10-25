import { Money } from '@pravah/kernel';
import {
  groupLines,
  naturalBalance,
  type AccountBalanceRow,
  type AccountRef,
  type ReportSection,
} from './types';

export interface BalanceSheet {
  readonly assets: readonly ReportSection[];
  readonly liabilities: readonly ReportSection[];
  readonly equity: readonly ReportSection[];
  /** Income minus expenses not yet closed to retained earnings; shown under equity. */
  readonly currentEarnings: Money;
  readonly totalAssets: Money;
  readonly totalLiabilities: Money;
  readonly totalEquity: Money;
  readonly isBalanced: boolean;
}

/** As-of balance sheet: closing balances (opening + movement) of balance-sheet accounts. */
export function buildBalanceSheet(
  accounts: readonly AccountRef[],
  balances: readonly AccountBalanceRow[],
  currency: string,
): BalanceSheet {
  const byAccount = new Map(balances.map((b) => [b.accountId, b]));
  const assets = [];
  const liabilities = [];
  const equity = [];
  let currentEarnings = Money.zero(currency);
  for (const account of accounts) {
    const b = byAccount.get(account.id);
    if (!b) continue;
    const amount = naturalBalance(
      account.type,
      b.openingDebit.add(b.debit),
      b.openingCredit.add(b.credit),
    );
    if (account.type === 'income' || account.type === 'expense') {
      currentEarnings =
        account.type === 'income' ? currentEarnings.add(amount) : currentEarnings.subtract(amount);
      continue;
    }
    if (amount.isZero()) continue;
    const line = {
      accountId: account.id,
      code: account.code,
      name: account.name,
      groupKey: account.groupKey,
      amount,
    };
    if (account.type === 'asset') assets.push(line);
    else if (account.type === 'liability') liabilities.push(line);
    else equity.push(line);
  }
  const assetSections = groupLines(assets, currency);
  const liabilitySections = groupLines(liabilities, currency);
  const equitySections = groupLines(equity, currency);
  const totalAssets = Money.sum(
    assetSections.map((s) => s.total),
    currency,
  );
  const totalLiabilities = Money.sum(
    liabilitySections.map((s) => s.total),
    currency,
  );
  const totalEquity = Money.sum(
    equitySections.map((s) => s.total),
    currency,
  ).add(currentEarnings);
  return {
    assets: assetSections,
    liabilities: liabilitySections,
    equity: equitySections,
    currentEarnings,
    totalAssets,
    totalLiabilities,
    totalEquity,
    isBalanced: totalAssets.equals(totalLiabilities.add(totalEquity)),
  };
}
