import { Money, type MoneyJson } from '@pravah/kernel';

/**
 * A report flattened for export: the columns and rows the screen shows. CSV and PDF are both
 * rendered from it, so they never disagree. Money stays `MoneyJson` until the renderer: CSV
 * writes plain decimals a spreadsheet can sum, PDF writes formatted amounts.
 */
export type ExportCell = string | MoneyJson | null;

export interface ExportColumn {
  readonly key: string;
  readonly label: string;
  readonly kind?: 'text' | 'money';
  /** Share of the PDF page width (1 by default). */
  readonly weight?: number;
  readonly wrap?: boolean;
}

export interface ExportTable {
  readonly title: string;
  readonly subtitle: string;
  readonly columns: readonly ExportColumn[];
  readonly rows: readonly Readonly<Record<string, ExportCell>>[];
  readonly totals: Readonly<Record<string, ExportCell>> | null;
}

/**
 * Text cells that start with `=`, `+`, `-`, `@`, tab or carriage return are formulas to a
 * spreadsheet; a leading apostrophe makes them text (CSV injection). Plain numbers are left alone.
 */
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

export function csvCell(value: string): string {
  const safe = FORMULA_START.test(value) && !PLAIN_NUMBER.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function isMoney(cell: ExportCell): cell is MoneyJson {
  return typeof cell === 'object' && cell !== null;
}

/** A cell as CSV text: money in major units with its decimals (`-1250.50`), text as is. */
export function csvValue(cell: ExportCell): string {
  if (cell === null) return '';
  return isMoney(cell) ? Money.fromJSON(cell).toMajorString() : cell;
}

/** A cell as display text: money through `Money.format()` in the given locale. */
export function displayValue(cell: ExportCell, locale: string): string {
  if (cell === null) return '';
  return isMoney(cell) ? Money.fromJSON(cell).format({ locale }) : cell;
}

/** RFC 4180 CSV with a header row and, when present, a totals row last. */
export function toCsv(table: ExportTable): string {
  const keys = table.columns.map((column) => column.key);
  const line = (cells: readonly string[]) => cells.map(csvCell).join(',');
  const lines = [
    line(table.columns.map((column) => column.label)),
    ...table.rows.map((row) => line(keys.map((key) => csvValue(row[key] ?? null)))),
  ];
  const totals = table.totals;
  if (totals) lines.push(line(keys.map((key) => csvValue(totals[key] ?? null))));
  return `${lines.join('\r\n')}\r\n`;
}

/** Rows as display strings, for the PDF renderer. */
export function toDisplayRows(
  rows: readonly Readonly<Record<string, ExportCell>>[],
  columns: readonly ExportColumn[],
  locale: string,
): Record<string, string>[] {
  return rows.map((row) =>
    Object.fromEntries(
      columns.map((column) => [column.key, displayValue(row[column.key] ?? null, locale)]),
    ),
  );
}
