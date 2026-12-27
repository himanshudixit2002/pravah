import { type ReportCellDto, type ReportResultDto } from '@pravah/reporting';
import { formatNumber } from '@/i18n/format';
import { type ExportCell, type ExportTable } from './export-table';
import { formatBasisPoints } from './statements';

type ColumnType = ReportResultDto['columns'][number]['type'];

function isMoney(cell: ReportCellDto): cell is { amount: string; currency: string } {
  return typeof cell === 'object' && cell !== null && 'amount' in cell;
}

function isQuantity(cell: ReportCellDto): cell is { scaled: string; unit: string } {
  return typeof cell === 'object' && cell !== null && 'scaled' in cell;
}

/** A quantity stored ×1000 as text: "12.5 kg", "3 pcs" (exact, no floats). */
export function formatQuantity(scaled: string, unit: string, locale: string): string {
  const value = BigInt(scaled);
  const negative = value < 0n;
  const magnitude = negative ? -value : value;
  const whole = formatNumber(magnitude / 1000n, { locale });
  const fraction = (magnitude % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''} ${unit}`;
}

/**
 * One cell of a registered report as text (dates, numbers, quantities, percentages, booleans);
 * money stays `MoneyJson` so the screen and the downloads format it themselves.
 */
export function resultCell(
  cell: ReportCellDto,
  type: ColumnType,
  options: { readonly locale: string; readonly yes: string; readonly no: string },
): ExportCell {
  if (cell === null) return null;
  if (isMoney(cell)) return cell;
  if (isQuantity(cell)) return formatQuantity(cell.scaled, cell.unit, options.locale);
  switch (type) {
    case 'percent':
      return typeof cell === 'string' || typeof cell === 'number'
        ? `${formatBasisPoints(String(cell))}%`
        : null;
    case 'integer':
      return typeof cell === 'number' || (typeof cell === 'string' && /^-?\d+$/.test(cell))
        ? formatNumber(BigInt(cell), { locale: options.locale })
        : String(cell);
    case 'boolean':
      return cell === true ? options.yes : options.no;
    default:
      return String(cell);
  }
}

/** A registered report's result as an export table (CSV and PDF downloads of the runner). */
export function resultToExportTable(
  result: ReportResultDto,
  options: {
    readonly locale: string;
    readonly yes: string;
    readonly no: string;
    readonly subtitle: string;
  },
): ExportTable {
  const row = (values: Readonly<Record<string, ReportCellDto>>) =>
    Object.fromEntries(
      result.columns.map((column) => [
        column.key,
        resultCell(values[column.key] ?? null, column.type, options),
      ]),
    );
  return {
    title: result.title,
    subtitle: options.subtitle,
    columns: result.columns.map((column) => ({
      key: column.key,
      label: column.label,
      kind: column.type === 'money' ? 'money' : 'text',
    })),
    rows: result.rows.map(row),
    totals: result.totals === null ? null : row(result.totals),
  };
}
