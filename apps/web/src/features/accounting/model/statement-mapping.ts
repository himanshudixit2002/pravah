import { type StatementColumnMappingDto } from '@pravah/accounting';

/**
 * The column-mapping step of the statement import wizard. The browser reads only the header and a
 * few sample rows to offer the bank's own column names; the server parses the whole file with
 * accounting's statement parser using exactly the mapping chosen here (preview, then commit).
 */
export const STATEMENT_COLUMNS = [
  'date',
  'narration',
  'debit',
  'credit',
  'amount',
  'balance',
] as const;
export type StatementColumn = (typeof STATEMENT_COLUMNS)[number];

/** Header name per column; `null` = not in this file. */
export type ColumnMapping = Readonly<Record<StatementColumn, string | null>>;

export interface StatementSample {
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
  /** Data rows in the file (non-empty lines after the header). */
  readonly rowCount: number;
}

export const MAPPING_PROBLEMS = {
  noHeader: 'NO_HEADER',
  dateRequired: 'DATE_REQUIRED',
  narrationRequired: 'NARRATION_REQUIRED',
  amountRequired: 'AMOUNT_REQUIRED',
  duplicateColumn: 'DUPLICATE_COLUMN',
} as const;
export type MappingProblem = (typeof MAPPING_PROBLEMS)[keyof typeof MAPPING_PROBLEMS];

/** One CSV line into cells: quoted fields, doubled quotes inside quotes, cells trimmed. */
export function splitCsvRow(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      cells.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

/** The header and the first `sampleSize` data rows of a CSV statement (BOM and blank lines dropped). */
export function readStatementSample(text: string, sampleSize = 5): StatementSample {
  const lines = text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  const [headerLine, ...dataLines] = lines;
  if (headerLine === undefined) return { headers: [], rows: [], rowCount: 0 };
  const headers = splitCsvRow(headerLine);
  return {
    headers: headers.every((header) => header === '') ? [] : headers,
    rows: dataLines.slice(0, sampleSize).map(splitCsvRow),
    rowCount: dataLines.length,
  };
}

/** The named, distinct headers a column can be mapped to (blank header cells are skipped). */
export function headerChoices(sample: StatementSample): string[] {
  return [...new Set(sample.headers.filter((header) => header !== ''))];
}

const normalise = (header: string) => header.toLowerCase().replace(/[^a-z]/g, '');

/**
 * Header names Indian bank exports use (HDFC, SBI, ICICI, Axis, Kotak...), to preselect each
 * column; the user confirms or changes every choice before the server parses anything.
 */
const ALIASES: Readonly<Record<StatementColumn, readonly string[]>> = {
  date: ['date', 'txndate', 'transactiondate', 'valuedate', 'postingdate', 'trandate'],
  narration: [
    'narration',
    'description',
    'particulars',
    'details',
    'remarks',
    'transactiondetails',
    'transactionremarks',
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
  amount: ['amount', 'transactionamount', 'amountinr'],
  balance: ['balance', 'closingbalance', 'runningbalance', 'availablebalance'],
};

export function guessMapping(headers: readonly string[]): ColumnMapping {
  const used = new Set<string>();
  const pick = (column: StatementColumn): string | null => {
    const found = headers.find(
      (header) => !used.has(header) && ALIASES[column].includes(normalise(header)),
    );
    if (found !== undefined) used.add(found);
    return found ?? null;
  };
  const mapping: Record<StatementColumn, string | null> = {
    date: pick('date'),
    narration: pick('narration'),
    debit: pick('debit'),
    credit: pick('credit'),
    amount: null,
    balance: pick('balance'),
  };
  // A signed amount column only matters when the file has no separate debit/credit columns.
  if (mapping.debit === null && mapping.credit === null) mapping.amount = pick('amount');
  return mapping;
}

/** What still stops the import: required columns and a header used for two columns. */
export function mappingProblems(sample: StatementSample, mapping: ColumnMapping): MappingProblem[] {
  if (sample.headers.length === 0) return [MAPPING_PROBLEMS.noHeader];
  const problems: MappingProblem[] = [];
  if (mapping.date === null) problems.push(MAPPING_PROBLEMS.dateRequired);
  if (mapping.narration === null) problems.push(MAPPING_PROBLEMS.narrationRequired);
  if (mapping.debit === null && mapping.credit === null && mapping.amount === null) {
    problems.push(MAPPING_PROBLEMS.amountRequired);
  }
  const chosen = STATEMENT_COLUMNS.map((column) => mapping[column]).filter(
    (header): header is string => header !== null,
  );
  if (new Set(chosen).size !== chosen.length) problems.push(MAPPING_PROBLEMS.duplicateColumn);
  return problems;
}

/** The contract's column mapping: every chosen column named explicitly, the rest left out. */
export function toColumnMapping(mapping: ColumnMapping): StatementColumnMappingDto {
  const result: Record<string, string> = {};
  for (const column of STATEMENT_COLUMNS) {
    const header = mapping[column];
    if (header !== null) result[column] = header;
  }
  return result;
}

/** The sample values of one header, for the preview under each mapping select. */
export function sampleValues(sample: StatementSample, header: string | null, limit = 3): string[] {
  if (header === null) return [];
  const index = sample.headers.indexOf(header);
  if (index < 0) return [];
  return sample.rows
    .map((row) => row[index] ?? '')
    .filter((value) => value !== '')
    .slice(0, limit);
}
