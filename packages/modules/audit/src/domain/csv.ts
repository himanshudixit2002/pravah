export type CsvField = string | number | boolean | null | undefined;

const RECORD_TERMINATOR = '\r\n';
const NEEDS_QUOTING = /[",\r\n]/;

/**
 * RFC 4180 escaping: fields containing a comma, a quote or a line break are quoted and embedded
 * quotes are doubled. `null`/`undefined` become empty fields; numbers and booleans their JS text.
 */
export function escapeCsvField(field: CsvField): string {
  if (field === null || field === undefined) return '';
  const text = typeof field === 'string' ? field : String(field);
  return NEEDS_QUOTING.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Spreadsheets execute cells that start with `=`, `+`, `-`, `@` or a tab. Exports of user-entered
 * text prefix those with an apostrophe so the cell stays text (OWASP "CSV injection").
 */
export function neutralizeFormula(field: string): string {
  return /^[=+\-@\t\r]/.test(field) ? `'${field}` : field;
}

/**
 * Accumulates rows into CSV text. The export use case feeds it one page at a time, so memory grows
 * with the output only, never with the query result set.
 */
export class CsvBuilder {
  private readonly parts: string[] = [];
  private rows = 0;

  constructor(header?: readonly string[]) {
    if (header) this.appendRow(header);
  }

  appendRow(fields: readonly CsvField[]): void {
    this.parts.push(fields.map(escapeCsvField).join(',') + RECORD_TERMINATOR);
    this.rows += 1;
  }

  /** Rows appended so far, header included. */
  get rowCount(): number {
    return this.rows;
  }

  /** Bytes a UTF-8 encoder would produce; used for size limits without building the string twice. */
  get approximateLength(): number {
    return this.parts.reduce((sum, part) => sum + part.length, 0);
  }

  toString(): string {
    return this.parts.join('');
  }
}

/**
 * RFC 4180 parser used by tests to prove `parseCsv(build(rows))` round-trips and by any importer
 * later. Accepts `\r\n` and `\n` terminators; a trailing terminator does not create an empty row.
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
      if (ch === '"') {
        if (text.charAt(i + 1) === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && field.length === 0) {
      quoted = true;
      i += 1;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += ch === '\r' && text.charAt(i + 1) === '\n' ? 2 : 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
