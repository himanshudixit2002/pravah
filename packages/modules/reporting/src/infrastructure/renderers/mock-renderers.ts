import { ok, type DomainError, type Result } from '@pravah/kernel';
import { cellText, type ReportTable } from '../../domain/report-table';
import { type RenderedReport, type ReportRenderer } from '../../domain/ports';

/** A plain-text table, so the export flow (job row → file → download) runs end to end. */
function textTable(
  table: ReportTable,
  heading: string,
  meta: { readonly title: string; readonly generatedAt: Date },
): string {
  const lines = [heading, meta.title, meta.generatedAt.toISOString(), ''];
  lines.push(table.columns.map((column) => column.label).join('\t'));
  const record = (row: ReportTable['rows'][number]) =>
    table.columns.map((column) => cellText(row[column.key] ?? null, column.type)).join('\t');
  for (const row of table.rows) lines.push(record(row));
  if (table.totals !== null) lines.push(record(table.totals));
  return `${lines.join('\n')}\n`;
}

/**
 * TODO(later-xlsx-export): a real XLSX writer (the zip container needs a library, which needs an
 * ADR). Until then this mock lets the in-memory and demo wiring exercise the Excel option; the
 * Supabase composition registers only CSV, so production answers `REPORT_EXPORT_FORMAT_UNAVAILABLE`.
 */
export class MockXlsxReportRenderer implements ReportRenderer {
  readonly format = 'xlsx' as const;

  render(
    table: ReportTable,
    meta: { readonly title: string; readonly generatedAt: Date },
  ): Result<RenderedReport, DomainError> {
    return ok({
      content: textTable(table, 'MOCK XLSX EXPORT (tab separated)', meta),
      contentType: 'text/plain; charset=utf-8',
      extension: 'txt',
    });
  }
}

/**
 * TODO(later-pdf-report): the web app renders report PDFs with pdf-lib (`report-pdf.ts`) and can
 * register that renderer here; this mock keeps the PDF option working in tests and demos.
 */
export class MockPdfReportRenderer implements ReportRenderer {
  readonly format = 'pdf' as const;

  render(
    table: ReportTable,
    meta: { readonly title: string; readonly generatedAt: Date },
  ): Result<RenderedReport, DomainError> {
    return ok({
      content: textTable(table, 'MOCK PDF EXPORT (plain text)', meta),
      contentType: 'text/plain; charset=utf-8',
      extension: 'txt',
    });
  }
}
