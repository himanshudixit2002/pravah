import { Money } from '@pravah/kernel';
import { type AccountType } from '../account';
import { type AccountId } from '../ids';
import { type AccountBalanceRow, type AccountRef } from './types';

export interface TrialBalanceRow {
  readonly accountId: AccountId;
  readonly code: string;
  readonly name: string;
  readonly type: AccountType;
  readonly groupKey: string;
  readonly openingDebit: Money;
  readonly openingCredit: Money;
  readonly debit: Money;
  readonly credit: Money;
  readonly closingDebit: Money;
  readonly closingCredit: Money;
}

export interface TrialBalance {
  readonly rows: readonly TrialBalanceRow[];
  readonly totals: {
    readonly openingDebit: Money;
    readonly openingCredit: Money;
    readonly debit: Money;
    readonly credit: Money;
    readonly closingDebit: Money;
    readonly closingCredit: Money;
  };
  /** Debits equal credits in every column; false means the ledger itself is corrupt. */
  readonly isBalanced: boolean;
}

/** Nets a debit / credit pair onto one side. */
export function netSides(debit: Money, credit: Money): { debit: Money; credit: Money } {
  const net = debit.subtract(credit);
  const zero = Money.zero(debit.currency.code);
  return net.isNegative() ? { debit: zero, credit: net.abs() } : { debit: net, credit: zero };
}

export function buildTrialBalance(
  accounts: readonly AccountRef[],
  balances: readonly AccountBalanceRow[],
  currency: string,
  options: { readonly includeZero?: boolean } = {},
): TrialBalance {
  const byAccount = new Map(balances.map((b) => [b.accountId, b]));
  const zero = Money.zero(currency);
  const rows: TrialBalanceRow[] = [];
  for (const account of [...accounts].sort((a, b) => a.code.localeCompare(b.code))) {
    const b = byAccount.get(account.id);
    const opening = netSides(b?.openingDebit ?? zero, b?.openingCredit ?? zero);
    const debit = b?.debit ?? zero;
    const credit = b?.credit ?? zero;
    const closing = netSides(opening.debit.add(debit), opening.credit.add(credit));
    const allZero =
      opening.debit.isZero() && opening.credit.isZero() && debit.isZero() && credit.isZero();
    if (allZero && !(options.includeZero ?? false)) continue;
    rows.push({
      accountId: account.id,
      code: account.code,
      name: account.name,
      type: account.type,
      groupKey: account.groupKey,
      openingDebit: opening.debit,
      openingCredit: opening.credit,
      debit,
      credit,
      closingDebit: closing.debit,
      closingCredit: closing.credit,
    });
  }
  const sum = (pick: (r: TrialBalanceRow) => Money) => Money.sum(rows.map(pick), currency);
  const totals = {
    openingDebit: sum((r) => r.openingDebit),
    openingCredit: sum((r) => r.openingCredit),
    debit: sum((r) => r.debit),
    credit: sum((r) => r.credit),
    closingDebit: sum((r) => r.closingDebit),
    closingCredit: sum((r) => r.closingCredit),
  };
  return {
    rows,
    totals,
    isBalanced:
      totals.openingDebit.equals(totals.openingCredit) &&
      totals.debit.equals(totals.credit) &&
      totals.closingDebit.equals(totals.closingCredit),
  };
}
