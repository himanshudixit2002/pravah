import 'server-only';
import { getTranslations } from 'next-intl/server';
import { type AppLocale } from '@/i18n/config';
import { formatDateTime } from '@/i18n/format';
import { renderReportPdf, type ReportPdfColumn } from '@/server/pdf/report-pdf';
import { toDisplayRows, type ExportTable } from '../model/export-table';

/**
 * PDFs render with the standard fonts, which cannot draw Devanagari (README "PDF generation"), so
 * report PDFs always use the en-IN labels; money arrives formatted (₹ becomes "Rs." in the file).
 */
export const PDF_LOCALE: AppLocale = 'en-IN';

export interface PdfContext {
  readonly organization: string;
  readonly generatedAt: Date;
  readonly timeZone: string;
}

/** A report table as a PDF: title, subtitle, organization, the rows and the totals row. */
export async function renderTablePdf(table: ExportTable, context: PdfContext): Promise<Uint8Array> {
  const t = await getTranslations({ locale: PDF_LOCALE, namespace: 'common.pdf.report' });
  const columns: ReportPdfColumn[] = table.columns.map((column) => ({
    key: column.key,
    label: column.label,
    weight: column.weight ?? 1,
    align: column.kind === 'money' ? 'right' : 'left',
    ...(column.wrap ? { wrap: true } : {}),
  }));
  return renderReportPdf(
    {
      title: table.title,
      subtitle: table.subtitle,
      organization: context.organization,
      columns,
      rows: toDisplayRows(table.rows, table.columns, PDF_LOCALE),
      totals: table.totals
        ? (toDisplayRows([table.totals], table.columns, PDF_LOCALE)[0] ?? null)
        : null,
      emptyText: t('empty'),
      orientation: table.columns.length > 6 ? 'landscape' : 'portrait',
    },
    {
      generatedLabel: t('generated', {
        date: formatDateTime(context.generatedAt, {
          locale: PDF_LOCALE,
          timeZone: context.timeZone,
        }),
      }),
      pageOf: (page, pages) => t('pageOf', { page, pages }),
      generatedAt: context.generatedAt,
      locale: PDF_LOCALE,
    },
  );
}

/** A PDF download response with a safe file name. */
export function pdfResponse(bytes: Uint8Array, fileName: string): Response {
  return new Response(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${safeFileName(fileName)}.pdf"`,
      'cache-control': 'private, no-store',
    },
  });
}

/** A CSV download response (UTF-8 with BOM so spreadsheet apps read ₹ and Hindi correctly). */
export function csvResponse(csv: string, fileName: string): Response {
  return new Response(`﻿${csv}`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${safeFileName(fileName)}.csv"`,
      'cache-control': 'private, no-store',
    },
  });
}

export function safeFileName(name: string): string {
  return (
    name
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 100) || 'report'
  );
}
