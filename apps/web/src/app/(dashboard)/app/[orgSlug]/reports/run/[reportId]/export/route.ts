import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { requireFinancePage } from '@/features/accounting/server/page';
import { toCsv } from '@/features/reports/model/export-table';
import {
  fieldsFromJsonSchema,
  initialParamValues,
  toReportParams,
} from '@/features/reports/model/report-params';
import { resultToExportTable } from '@/features/reports/model/report-result';
import {
  csvResponse,
  PDF_LOCALE,
  pdfResponse,
  renderTablePdf,
} from '@/features/reports/server/pdf';
import { getReporting } from '@/features/reports/server/reporting';
import { loadDescriptor } from '@/features/reports/views/report-run-view';

/** CSV or PDF of a registered report for the parameters in the URL (`report.export`). */
export async function GET(
  request: Request,
  { params }: RouteContext<'/app/[orgSlug]/reports/run/[reportId]/export'>,
) {
  const { orgSlug, reportId } = await params;
  const context = await requireFinancePage(orgSlug, 'reports');
  if (!context.can.reportExport) notFound();
  const { descriptor, title } = await loadDescriptor(context, decodeURIComponent(reportId));
  const url = new URL(request.url);
  const format = url.searchParams.get('format') === 'pdf' ? 'pdf' : 'csv';
  const fields = fieldsFromJsonSchema(descriptor.parameters);
  const values = initialParamValues(fields, Object.fromEntries(url.searchParams), {
    from: context.today,
    to: context.today,
    month: context.today.slice(0, 7),
  });
  const reporting = await getReporting();
  const result = await reporting.useCases.runReport.execute(
    { reportId: descriptor.id, params: toReportParams(fields, values) },
    context.actor.ctx,
  );
  if (!result.ok) notFound();
  const locale = format === 'pdf' ? PDF_LOCALE : await getLocale();
  const t = await getTranslations({ locale, namespace: 'dashboard.reports' });
  const table = resultToExportTable(
    { ...result.value, title },
    { locale, yes: t('yes'), no: t('no'), subtitle: context.actor.organization.displayName },
  );
  const fileName = `${descriptor.id}-${context.today}`;
  if (format === 'csv') return csvResponse(toCsv(table), fileName);
  const bytes = await renderTablePdf(table, {
    organization: context.actor.organization.displayName,
    generatedAt: context.container.platform.clock.now(),
    timeZone: context.timeZone,
  });
  return pdfResponse(bytes, fileName);
}
