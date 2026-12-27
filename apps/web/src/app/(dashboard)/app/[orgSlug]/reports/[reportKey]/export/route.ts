import { notFound } from 'next/navigation';
import { getLocale } from 'next-intl/server';
import { requireFinancePage } from '@/features/accounting/server/page';
import { isReportKey } from '@/features/accounting/shared/paths';
import { toCsv } from '@/features/reports/model/export-table';
import {
  csvResponse,
  PDF_LOCALE,
  pdfResponse,
  renderTablePdf,
} from '@/features/reports/server/pdf';
import { loadReport, REPORT_FEATURE } from '@/features/reports/server/report-loaders';
import { readReportScope } from '@/features/reports/server/report-query';
import { type AppLocale } from '@/i18n/config';

/**
 * CSV or PDF of a finance report for the same parameters as its page (`report.export`). The CSV
 * uses the member's language; the PDF uses en-IN labels (standard PDF fonts have no Devanagari).
 */
export async function GET(
  request: Request,
  { params }: RouteContext<'/app/[orgSlug]/reports/[reportKey]/export'>,
) {
  const { orgSlug, reportKey } = await params;
  if (!isReportKey(reportKey)) notFound();
  const context = await requireFinancePage(orgSlug, 'reports');
  if (
    !context.can.view ||
    !context.can.reportExport ||
    !context.features[REPORT_FEATURE[reportKey]]
  )
    notFound();
  const url = new URL(request.url);
  const format = url.searchParams.get('format') === 'pdf' ? 'pdf' : 'csv';
  const scope = await readReportScope(context, Object.fromEntries(url.searchParams));
  const fileName = `${reportKey}-${scope.query.range.from}-${scope.query.range.to}`;
  if (format === 'csv') {
    const locale = (await getLocale()) as AppLocale;
    const { table } = await loadReport(context, reportKey, scope.query, locale);
    return csvResponse(toCsv(table), fileName);
  }
  const { table } = await loadReport(context, reportKey, scope.query, PDF_LOCALE);
  const bytes = await renderTablePdf(table, {
    organization: context.actor.organization.displayName,
    generatedAt: context.container.platform.clock.now(),
    timeZone: context.timeZone,
  });
  return pdfResponse(bytes, fileName);
}
