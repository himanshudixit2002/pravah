import { Money, err, ok, type Result } from '@pravah/kernel';
import { type ParsedStatementRow } from './bank';
import { isoDateFromParts, type IsoDate } from './dates';
import { AccountingErrors } from './errors';

/** Header aliases Indian bank exports use; matching is case-insensitive on letters only. */
const COLUMN_ALIASES: Readonly<Record<keyof RawColumns, readonly string[]>> = {
  date: ['date', 'txndate', 'transactiondate', 'valuedate', 'postingdate'],
  narration: [
    'narration',
    'description',
    'particulars',
    'details',
    'remarks',
    'transactiondetails',
  ],
  debit: [
    'debit',
    'withdrawal',
    'withdrawalamt',
    'withdrawalamount',
    'debitamount',
    'dr',
    'paidout',
  ],
  credit: ['credit', 'deposit', 'depositamt', 'depositamount', 'creditamount', 'cr', 'paidin'],
  balance: ['balance', 'closingbalance', 'runningbalance', 'availablebalance'],
  amount: ['amount', 'transactionamount'],
};

interface RawColumns {
  date: number;
  narration: number;
  debit: number;
  credit: number;
  balance: number;
  amount: number;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Accepts YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD-MMM-YYYY and DD MMM YYYY. */
export function parseStatementDate(raw: string): IsoDate | null {
  const text = raw.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (m) return safeDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/.exec(text);
  if (m) {
    const year = Number(m[3]);
    return safeDate(year < 100 ? 2000 + year : year, Number(m[2]), Number(m[1]));
  }
  m = /^(\d{1,2})[\s/-]([A-Za-z]{3})[A-Za-z]*[\s/,-]+(\d{2,4})/.exec(text);
  if (m) {
    const month = MONTHS.indexOf((m[2] ?? '').toLowerCase()) + 1;
    const year = Number(m[3]);
    return month === 0 ? null : safeDate(year < 100 ? 2000 + year : year, month, Number(m[1]));
  }
  return null;
}

function safeDate(year: number, month: number, day: number): IsoDate | null {
  try {
    return isoDateFromParts(year, month, day);
  } catch {
    return null;
  }
}

/** "1,23,456.78", "₹1,000", "500.00 Dr", "(250)" -> Money; blanks are zero. */
export function parseStatementAmount(raw: string, currency: string): Money | null {
  let text = raw.trim().replace(/[₹$,\s]/g, '');
  if (text === '' || text === '-') return Money.zero(currency);
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  const suffix = /(dr|cr)$/i.exec(text);
  if (suffix) text = text.slice(0, -2);
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  try {
    const money = Money.fromMajor(text, currency);
    return negative ? money.negate() : money;
  } catch {
    return null;
  }
}

/** RFC 4180-ish: quoted fields, doubled quotes, CRLF or LF. */
export function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

function normaliseHeader(cell: string): string {
  return cell.toLowerCase().replace(/[^a-z]/g, '');
}

/**
 * Explicit header names chosen in the import wizard's column mapping. Each overrides the alias
 * lookup for its column; a named header that is not in the file is an error, not a silent miss.
 */
export interface StatementColumnMapping {
  readonly date?: string | undefined;
  readonly narration?: string | undefined;
  readonly debit?: string | undefined;
  readonly credit?: string | undefined;
  readonly balance?: string | undefined;
  readonly amount?: string | undefined;
}

const COLUMN_KEYS = ['date', 'narration', 'debit', 'credit', 'balance', 'amount'] as const;

function locateColumns(
  header: readonly string[],
  mapping: StatementColumnMapping = {},
): Result<RawColumns> {
  const normalised = header.map(normaliseHeader);
  const columns: RawColumns = {
    date: -1,
    narration: -1,
    debit: -1,
    credit: -1,
    balance: -1,
    amount: -1,
  };
  for (const key of COLUMN_KEYS) {
    const named = mapping[key];
    if (named !== undefined) {
      const index = normalised.indexOf(normaliseHeader(named));
      if (index < 0)
        return err(
          AccountingErrors.StatementParseFailed({ reason: 'mapped column missing', column: named }),
        );
      columns[key] = index;
    } else {
      columns[key] = normalised.findIndex((cell) => COLUMN_ALIASES[key].includes(cell));
    }
  }
  if (columns.date < 0 || columns.narration < 0) {
    return err(
      AccountingErrors.StatementParseFailed({ reason: 'date and narration columns required' }),
    );
  }
  if (columns.debit < 0 && columns.credit < 0 && columns.amount < 0) {
    return err(
      AccountingErrors.StatementParseFailed({ reason: 'debit/credit or amount column required' }),
    );
  }
  return ok(columns);
}

/**
 * Parses a bank CSV export with columns date, narration, debit, credit, balance (or a signed amount
 * column) into statement rows. Empty lines and rows that move no money (opening or closing balance
 * rows) are skipped; a row with both a withdrawal and a deposit, or any unreadable cell, fails the
 * whole file with its line number so nothing half-imports.
 */
export function parseStatementCsv(
  text: string,
  currency = 'INR',
  mapping: StatementColumnMapping = {},
): Result<readonly ParsedStatementRow[]> {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  const headerLine = lines[0];
  if (headerLine === undefined)
    return err(AccountingErrors.StatementParseFailed({ reason: 'empty file' }));
  const located = locateColumns(splitCsvLine(headerLine), mapping);
  if (!located.ok) return located;
  const columns = located.value;
  const rows: ParsedStatementRow[] = [];
  for (const [index, line] of lines.slice(1).entries()) {
    const lineNo = index + 2;
    const row = parseRow(splitCsvLine(line), columns, currency);
    if (row === 'skip') continue;
    if (typeof row === 'string')
      return err(AccountingErrors.StatementParseFailed({ lineNo, field: row }));
    rows.push(row);
  }
  return ok(rows);
}

type RowOutcome = ParsedStatementRow | 'skip' | 'date' | 'amount' | 'balance' | 'sides';

function parseRow(cells: readonly string[], columns: RawColumns, currency: string): RowOutcome {
  const cell = (column: number): string => (column < 0 ? '' : (cells[column] ?? ''));
  const txnDate = parseStatementDate(cell(columns.date));
  if (txnDate === null) return 'date';
  let debit = parseStatementAmount(cell(columns.debit), currency);
  let credit = parseStatementAmount(cell(columns.credit), currency);
  if (columns.debit < 0 && columns.credit < 0) {
    const amount = parseStatementAmount(cell(columns.amount), currency);
    if (amount === null) return 'amount';
    debit = amount.isNegative() ? amount.abs() : Money.zero(currency);
    credit = amount.isPositive() ? amount : Money.zero(currency);
  }
  if (debit === null || credit === null) return 'amount';
  const balanceCell = cell(columns.balance);
  const balance =
    columns.balance < 0 || balanceCell === '' ? null : parseStatementAmount(balanceCell, currency);
  if (columns.balance >= 0 && balanceCell !== '' && balance === null) return 'balance';
  const out = debit.abs();
  const into = credit.abs();
  if (out.isZero() && into.isZero()) return 'skip';
  if (out.isPositive() && into.isPositive()) return 'sides';
  return { txnDate, narration: cell(columns.narration), debit: out, credit: into, balance };
}
