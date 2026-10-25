import { Money, err, ok, type Result } from '@pravah/kernel';
import { type Account } from './account';
import { type AccountMapping } from './account-mapping';
import { AccountingErrors } from './errors';
import { type AccountId } from './ids';
import { compactLines, credit, debit, type JournalLineInput } from './journal-line';

export interface OpeningBalanceEntry {
  readonly accountId: AccountId;
  readonly debit: Money | null;
  readonly credit: Money | null;
}

/**
 * Opening balances arrive as one side per account; the difference goes to Opening Balance Equity so
 * the import is always a balanced journal. Zero entries are ignored; two sides on one account or a
 * negative amount is a user error.
 */
export function buildOpeningBalanceLines(
  entries: readonly OpeningBalanceEntry[],
  accounts: ReadonlyMap<AccountId, Account>,
  mapping: AccountMapping,
  currency: string,
): Result<readonly JournalLineInput[]> {
  const equity = mapping.require('opening_balance_equity');
  if (!equity.ok) return equity;
  const lines: JournalLineInput[] = [];
  let net = Money.zero(currency);
  const seen = new Set<AccountId>();
  for (const entry of entries) {
    const account = accounts.get(entry.accountId);
    if (!account?.isActive)
      return err(AccountingErrors.OpeningBalanceInvalid({ accountId: entry.accountId }));
    if (seen.has(entry.accountId))
      return err(
        AccountingErrors.OpeningBalanceInvalid({ accountId: entry.accountId, reason: 'duplicate' }),
      );
    seen.add(entry.accountId);
    if (account.id === equity.value)
      return err(
        AccountingErrors.OpeningBalanceInvalid({ accountId: entry.accountId, reason: 'equity' }),
      );
    const d = entry.debit ?? Money.zero(currency);
    const c = entry.credit ?? Money.zero(currency);
    if (d.isNegative() || c.isNegative() || (d.isPositive() && c.isPositive()))
      return err(
        AccountingErrors.OpeningBalanceInvalid({ accountId: entry.accountId, reason: 'sides' }),
      );
    if (d.isZero() && c.isZero()) continue;
    lines.push(d.isPositive() ? debit(account.id, d) : credit(account.id, c));
    net = net.add(d).subtract(c);
  }
  if (lines.length === 0) return err(AccountingErrors.OpeningBalanceInvalid({ reason: 'empty' }));
  // Net debits need a matching credit to equity and vice versa.
  lines.push(credit(equity.value, net));
  return ok(compactLines(lines));
}
