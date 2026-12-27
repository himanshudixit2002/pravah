import { type ImportOpeningBalancesInput } from '@pravah/accounting';
import { type AccountOption } from './account-options';
import { splitCsvRow } from './statement-mapping';

/**
 * Opening balances as typed or pasted from a spreadsheet (`code, debit, credit` per line, comma
 * or tab separated, amounts in rupees). The use case balances whatever is entered against Opening
 * Balance Equity, so rows need not balance among themselves.
 */
export interface OpeningBalanceRow {
  readonly accountId: string;
  /** Minor units; null when empty. */
  readonly debit: string | null;
  readonly credit: string | null;
}

export interface PasteResult {
  readonly rows: readonly OpeningBalanceRow[];
  /** 1-based line numbers that could not be read (unknown code or amount). */
  readonly rejectedLines: readonly number[];
}

/** Rupees as typed in a sheet ("1,23,456.50", "₹500") to minor units; null when blank or invalid. */
export function rupeesToMinor(raw: string): string | null | 'invalid' {
  const text = raw.trim().replace(/[₹,\s]/g, '');
  if (text === '' || text === '-') return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return 'invalid';
  const whole = match[1] ?? '0';
  const fraction = (match[2] ?? '').padEnd(2, '0');
  const minor = (BigInt(whole) * 100n + BigInt(fraction)).toString();
  return minor === '0' ? null : minor;
}

export function parseOpeningBalancesPaste(
  text: string,
  accounts: readonly AccountOption[],
): PasteResult {
  const byCode = new Map(accounts.map((account) => [account.code.toLowerCase(), account.id]));
  const rows: OpeningBalanceRow[] = [];
  const rejectedLines: number[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (line.trim() === '') return;
    const cells = line.includes('\t')
      ? line.split('\t').map((cell) => cell.trim())
      : splitCsvRow(line);
    const [code = '', debitCell = '', creditCell = ''] = cells;
    const accountId = byCode.get(code.toLowerCase());
    const debit = rupeesToMinor(debitCell);
    const credit = rupeesToMinor(creditCell);
    // A header row ("code,debit,credit") is skipped silently, not reported.
    if (index === 0 && accountId === undefined && debit === 'invalid') return;
    if (
      accountId === undefined ||
      debit === 'invalid' ||
      credit === 'invalid' ||
      (debit === null) === (credit === null)
    ) {
      rejectedLines.push(index + 1);
      return;
    }
    rows.push({ accountId, debit, credit });
  });
  return { rows, rejectedLines };
}

/** Rows that carry exactly one amount, as the use case's entries. */
export function toOpeningBalancesInput(
  asOf: string,
  rows: readonly OpeningBalanceRow[],
  currency: string,
): ImportOpeningBalancesInput {
  return {
    asOf,
    entries: rows
      .filter((row) => row.accountId !== '' && (row.debit !== null) !== (row.credit !== null))
      .map((row) => ({
        accountId: row.accountId,
        debit: row.debit === null ? null : { amount: row.debit, currency },
        credit: row.credit === null ? null : { amount: row.credit, currency },
      })),
  };
}
