import { type TrialBalanceDto } from '@pravah/accounting';
import { subtractMinor } from '../shared/money';

/**
 * Closing balances per account from a trial balance, signed debit-positive (assets and expenses
 * read naturally; liabilities, equity and income come out negative unless flipped by `natural`).
 */
export function closingBalances(trialBalance: TrialBalanceDto): Map<string, string> {
  return new Map(
    trialBalance.rows.map((row) => [
      row.accountId,
      subtractMinor(row.closingDebit.amount, row.closingCredit.amount),
    ]),
  );
}

/** The balance as the account's own side reads it: credit-normal accounts flip the sign. */
export function naturalBalance(debitPositive: string, normalBalance: 'debit' | 'credit'): string {
  return normalBalance === 'debit' ? debitPositive : subtractMinor('0', debitPositive);
}
