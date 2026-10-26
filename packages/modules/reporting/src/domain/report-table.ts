import { Money, Quantity, formatUnscaled } from '@pravah/kernel';

/** Column types a report can declare; renderers and the UI format cells by type. */
export const COLUMN_TYPES = [
  'text',
  'integer',
  'money',
  'quantity',
  'percent',
  'date',
  'datetime',
  'boolean',
] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

export interface ReportColumn {
  readonly key: string;
  readonly label: string;
  readonly type: ColumnType;
}

/**
 * A cell value. `percent` cells hold basis points (bigint), `date` cells a `YYYY-MM-DD` string,
 * `datetime` cells a `Date`, `money` a `Money`, `quantity` a `Quantity`.
 */
export type ReportCell = string | number | bigint | boolean | Money | Quantity | Date | null;
export type ReportRow = Readonly<Record<string, ReportCell>>;

/** The result of running any report: what the report center shows and what exports render. */
export interface ReportTable {
  readonly columns: readonly ReportColumn[];
  readonly rows: readonly ReportRow[];
  readonly totals: ReportRow | null;
}

export function reportTable(
  columns: readonly ReportColumn[],
  rows: readonly ReportRow[],
  totals: ReportRow | null = null,
): ReportTable {
  return { columns, rows, totals };
}

function trimQuantity(text: string): string {
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

/** Plain text of a cell for CSV and other text renderers: no symbols, no digit grouping. */
export function cellText(cell: ReportCell, type: ColumnType): string {
  if (cell === null) return '';
  if (cell instanceof Money) return cell.toMajorString();
  if (cell instanceof Quantity) return cell.toDecimalString();
  if (cell instanceof Date)
    return type === 'date' ? cell.toISOString().slice(0, 10) : cell.toISOString();
  if (typeof cell === 'bigint') {
    if (type === 'percent') return formatUnscaled(cell, 2);
    if (type === 'quantity') return trimQuantity(formatUnscaled(cell, Quantity.SCALE));
    return cell.toString();
  }
  if (typeof cell === 'boolean') return cell ? 'true' : 'false';
  return String(cell);
}
