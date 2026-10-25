import { Money, type Result, ok } from '@pravah/kernel';
import { type Account } from './account';
import { type AccountMapping } from './account-mapping';
import { type AccountId } from './ids';
import { compactLines, credit, debit, type JournalLineInput } from './journal-line';
import { type AccountBalanceRow } from './reports/types';

export interface ClosingEntries {
  readonly lines: readonly JournalLineInput[];
  /** Positive when income exceeded expenses. */
  readonly netProfit: Money;
}

/**
 * Year-end close: every income and expense account is brought to zero and the net goes to
 * Retained Earnings. Balance-sheet accounts carry forward untouched, which is what "opening
 * balances for the next year" means in a continuous ledger.
 */
export function closingEntries(
  accounts: readonly Account[],
  balances: readonly AccountBalanceRow[],
  mapping: AccountMapping,
  currency: string,
): Result<ClosingEntries> {
  const retained = mapping.require('retained_earnings');
  if (!retained.ok) return retained;
  const byId = new Map<AccountId, Account>(accounts.map((a) => [a.id, a]));
  const lines: JournalLineInput[] = [];
  let netProfit = Money.zero(currency);
  for (const row of balances) {
    const account = byId.get(row.accountId);
    if (!account || (account.type !== 'income' && account.type !== 'expense')) continue;
    const closingDebit = row.openingDebit.add(row.debit);
    const closingCredit = row.openingCredit.add(row.credit);
    const net = closingDebit.subtract(closingCredit);
    if (net.isZero()) continue;
    // A debit balance is cleared with a credit of the same size, and vice versa.
    lines.push(net.isPositive() ? credit(account.id, net) : debit(account.id, net.abs()));
    netProfit = netProfit.subtract(net);
  }
  if (lines.length === 0) return ok({ lines: [], netProfit });
  lines.push(
    netProfit.isNegative()
      ? debit(retained.value, netProfit.abs())
      : credit(retained.value, netProfit),
  );
  return ok({ lines: compactLines(lines), netProfit });
}
