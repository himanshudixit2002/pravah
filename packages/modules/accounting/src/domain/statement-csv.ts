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

function locateColumns(header: readonly string[]): Result<RawColumns> {
  const normalised = header.map(normaliseHeader);
  const find = (key: keyof RawColumns): number =>
    normalised.findIndex((cell) => COLUMN_ALIASES[key].includes(cell));
  const columns: RawColumns = {
    date: find('date'),
    narration: find('narration'),
    debit: find('debit'),
    credit: find('credit'),
    balance: find('balance'),
    amount: find('amount'),
  };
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
 * column) into statement rows. Empty lines are skipped; a bad row fails the whole file with its line number.
 */
export function parseStatementCsv(
  text: string,
  currency = 'INR',
): Result<readonly ParsedStatementRow[]> {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  const headerLine = lines[0];
  if (headerLine === undefined)
    return err(AccountingErrors.StatementParseFailed({ reason: 'empty file' }));
  const located = locateColumns(splitCsvLine(headerLine));
  if (!located.ok) return located;
  const columns = located.value;
  const rows: ParsedStatementRow[] = [];
  for (const [index, line] of lines.slice(1).entries()) {
    const cells = splitCsvLine(line);
    const lineNo = index + 2;
    const cell = (column: number): string => (column < 0 ? '' : (cells[column] ?? ''));
    const txnDate = parseStatementDate(cell(columns.date));
    if (txnDate === null)
      return err(AccountingErrors.StatementParseFailed({ lineNo, field: 'date' }));
    let debit = parseStatementAmount(cell(columns.debit), currency);
    let credit = parseStatementAmount(cell(columns.credit), currency);
    if (columns.debit < 0 && columns.credit < 0) {
      const amount = parseStatementAmount(cell(columns.amount), currency);
      if (amount === null)
        return err(AccountingErrors.StatementParseFailed({ lineNo, field: 'amount' }));
      debit = amount.isNegative() ? amount.abs() : Money.zero(currency);
      credit = amount.isPositive() ? amount : Money.zero(currency);
    }
    if (debit === null || credit === null)
      return err(AccountingErrors.StatementParseFailed({ lineNo, field: 'amount' }));
    const balanceCell = cell(columns.balance);
    const balance =
      columns.balance < 0 || balanceCell === ''
        ? null
        : parseStatementAmount(balanceCell, currency);
    if (columns.balance >= 0 && balanceCell !== '' && balance === null)
      return err(AccountingErrors.StatementParseFailed({ lineNo, field: 'balance' }));
    rows.push({
      txnDate,
      narration: cell(columns.narration),
      debit: debit.isNegative() ? debit.abs() : debit,
      credit: credit.isNegative() ? credit.abs() : credit,
      balance,
    });
  }
  return ok(rows);
}
