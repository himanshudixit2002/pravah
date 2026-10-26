import { cellText, type ReportTable } from './report-table';

export type CsvField = string | number | boolean | null | undefined;

const RECORD_TERMINATOR = '\r\n';
const NEEDS_QUOTING = /[",\r\n]/;

/**
 * RFC 4180 escaping: a field containing a comma, a double quote or a line break is wrapped in
 * quotes and its quotes are doubled. `null` and `undefined` become empty fields.
 */
export function escapeCsvField(field: CsvField): string {
  if (field === null || field === undefined) return '';
  const text = typeof field === 'string' ? field : String(field);
  return NEEDS_QUOTING.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Spreadsheets execute cells starting with `=`, `+`, `-`, `@`, a tab or a carriage return. Text
 * typed by users (product names, customer names) is prefixed with an apostrophe so it stays text
 * (OWASP "CSV injection"). Numeric columns are never neutralised: `-12.50` must stay a number.
 */
export function neutralizeFormula(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** Accumulates rows into CSV text with CRLF record terminators. */
export class CsvBuilder {
  private readonly parts: string[] = [];
  private rows = 0;

  constructor(header?: readonly CsvField[]) {
    if (header) this.appendRow(header);
  }

  appendRow(fields: readonly CsvField[]): this {
    this.parts.push(fields.map(escapeCsvField).join(',') + RECORD_TERMINATOR);
    this.rows += 1;
    return this;
  }

  /** Rows appended so far, header included. */
  get rowCount(): number {
    return this.rows;
  }

  toString(): string {
    return this.parts.join('');
  }
}

/**
 * RFC 4180 parser: proves `parseCsv(build(rows))` round-trips (property test) and reads uploaded
 * CSV later. Accepts CRLF or LF; a trailing terminator does not add an empty row.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (quoted) {
      if (ch === '"' && text.charAt(i + 1) === '"') {
        field += '"';
        i += 2;
      } else if (ch === '"') {
        quoted = false;
        i += 1;
      } else {
        field += ch;
        i += 1;
      }
      continue;
    }
    if (ch === '"' && field.length === 0) {
      quoted = true;
      i += 1;
    } else if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
    } else if (ch === '\r' || ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += ch === '\r' && text.charAt(i + 1) === '\n' ? 2 : 1;
    } else {
      field += ch;
      i += 1;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Renders a report table: header of column labels, one record per row, then the totals row. */
export function tableToCsv(table: ReportTable): string {
  const csv = new CsvBuilder(table.columns.map((column) => neutralizeFormula(column.label)));
  const record = (row: ReportTable['rows'][number]): string[] =>
    table.columns.map((column) => {
      const text = cellText(row[column.key] ?? null, column.type);
      return column.type === 'text' ? neutralizeFormula(text) : text;
    });
  for (const row of table.rows) csv.appendRow(record(row));
  if (table.totals !== null) csv.appendRow(record(table.totals));
  return csv.toString();
}
