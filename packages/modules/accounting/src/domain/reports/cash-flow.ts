import { Money } from '@pravah/kernel';
import { type AccountBalanceRow, type AccountRef, type ReportLine } from './types';

export interface CashFlowSection {
  readonly lines: readonly ReportLine[];
  readonly total: Money;
}

export interface CashFlow {
  readonly netProfit: Money;
  readonly depreciation: Money;
  readonly workingCapital: CashFlowSection;
  readonly operating: Money;
  readonly investing: CashFlowSection;
  readonly financing: CashFlowSection;
  readonly netChange: Money;
  readonly openingCash: Money;
  readonly closingCash: Money;
  /** opening + net change = closing; true whenever the ledger is balanced. */
  readonly reconciles: boolean;
}

/** Groups that sit outside working capital. Everything else that is not cash or P&L is operating. */
const INVESTING_GROUPS = new Set(['fixed_assets', 'investments']);
const FINANCING_GROUPS = new Set(['loans', 'equity', 'retained_earnings', 'borrowings']);

function classify(
  account: AccountRef,
): 'cash' | 'pl' | 'depreciation' | 'investing' | 'financing' | 'operating' {
  if (account.isBank || account.isCash) return 'cash';
  if (account.type === 'income' || account.type === 'expense') return 'pl';
  if (account.systemKey === 'accumulated_depreciation') return 'depreciation';
  if (INVESTING_GROUPS.has(account.groupKey)) return 'investing';
  if (account.type === 'equity' || FINANCING_GROUPS.has(account.groupKey)) return 'financing';
  return 'operating';
}

/**
 * Indirect-method cash flow from account movements. The identity behind it: because every journal
 * balances, the movement of cash equals minus the movement of everything else. P&L movement is the
 * profit, accumulated depreciation is the non-cash add-back, and each balance-sheet account's
 * movement (credit minus debit) is its cash effect: growing receivables consume cash, growing
 * payables release it, buying assets is investing, loans and equity are financing.
 */
export function buildCashFlow(
  accounts: readonly AccountRef[],
  balances: readonly AccountBalanceRow[],
  currency: string,
): CashFlow {
  const byAccount = new Map(balances.map((b) => [b.accountId, b]));
  const zero = Money.zero(currency);
  let netProfit = zero;
  let depreciation = zero;
  let openingCash = zero;
  let closingCash = zero;
  const workingCapital: ReportLine[] = [];
  const investing: ReportLine[] = [];
  const financing: ReportLine[] = [];
  for (const account of accounts) {
    const b = byAccount.get(account.id);
    if (!b) continue;
    const movement = b.debit.subtract(b.credit);
    const effect = movement.negate();
    const line = { accountId: account.id, code: account.code, name: account.name, amount: effect };
    switch (classify(account)) {
      case 'cash':
        openingCash = openingCash.add(b.openingDebit.subtract(b.openingCredit));
        closingCash = closingCash.add(b.openingDebit.subtract(b.openingCredit)).add(movement);
        break;
      case 'pl':
        netProfit = netProfit.add(effect);
        break;
      case 'depreciation':
        depreciation = depreciation.add(effect);
        break;
      case 'investing':
        if (!effect.isZero()) investing.push(line);
        break;
      case 'financing':
        if (!effect.isZero()) financing.push(line);
        break;
      case 'operating':
        if (!effect.isZero()) workingCapital.push(line);
        break;
    }
  }
  const section = (lines: ReportLine[]): CashFlowSection => ({
    lines: [...lines].sort((a, b) => a.code.localeCompare(b.code)),
    total: Money.sum(
      lines.map((l) => l.amount),
      currency,
    ),
  });
  const wc = section(workingCapital);
  const inv = section(investing);
  const fin = section(financing);
  const operating = netProfit.add(depreciation).add(wc.total);
  const netChange = operating.add(inv.total).add(fin.total);
  return {
    netProfit,
    depreciation,
    workingCapital: wc,
    operating,
    investing: inv,
    financing: fin,
    netChange,
    openingCash,
    closingCash,
    reconciles: openingCash.add(netChange).equals(closingCash),
  };
}
