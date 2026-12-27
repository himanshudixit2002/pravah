import { type ReportDescriptorDto } from '@pravah/reporting';
import { Card, CardContent } from '@pravah/ui-web/components/card';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import { Download, FileSpreadsheet } from 'lucide-react';
import type { Route } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { Button } from '@pravah/ui-web/components/button';
import { MoneyText } from '@/components/money-text';
import { type Messages } from '@/i18n/messages';
import { valueOrFail } from '@/features/accounting/server/results';
import { type FinanceContext } from '@/features/accounting/server/scope';
import { fiscalYearOf, monthKeyOf, addMonths } from '@/features/accounting/shared/dates';
import { financePaths } from '@/features/accounting/shared/paths';
import { ReportParametersForm } from '../components/report-parameters-form';
import { SaveFilterButton } from '../components/saved-filters-panel';
import { ScheduleReportButton } from '../components/schedules-panel';
import { reportMessageKey } from '../model/report-catalog';
import {
  fieldsFromJsonSchema,
  initialParamValues,
  paramProblems,
  toParamQuery,
  toReportParams,
} from '../model/report-params';
import { resultCell } from '../model/report-result';
import { getReporting } from '../server/reporting';
import { one, type SearchParams } from '../server/report-query';

type CatalogKey = keyof Messages['dashboard']['reports']['catalog'];

/** A registered report's descriptor (404 when it does not exist or the member may not run it). */
export async function loadDescriptor(
  context: FinanceContext,
  reportId: string,
): Promise<{
  readonly descriptor: ReportDescriptorDto;
  readonly title: string;
  readonly description: string | null;
}> {
  const [reporting, tCatalog] = await Promise.all([
    getReporting(),
    getTranslations('dashboard.reports.catalog'),
  ]);
  const reports = valueOrFail(await reporting.queries.listReports.execute({}, context.actor.ctx));
  const descriptor = reports.find((report) => report.id === reportId);
  if (!descriptor) notFound();
  const key = reportMessageKey(descriptor.id) as CatalogKey;
  return tCatalog.has(`${key}.title`)
    ? { descriptor, title: tCatalog(`${key}.title`), description: tCatalog(`${key}.description`) }
    : { descriptor, title: descriptor.title, description: descriptor.description };
}

/**
 * The generic runner of a registered report: a parameter form generated from its schema, then
 * (with `?run=1`) its table with totals, the saved-filter, schedule and download actions.
 */
export async function ReportRunView({
  context,
  descriptor,
  title,
  search,
}: {
  readonly context: FinanceContext;
  readonly descriptor: ReportDescriptorDto;
  readonly title: string;
  readonly search: SearchParams;
}) {
  const [t, locale, branches] = await Promise.all([
    getTranslations('dashboard.reports'),
    getLocale(),
    context.container.organizations.queries.listBranches.execute(context.actor.ctx),
  ]);
  const fields = fieldsFromJsonSchema(descriptor.parameters);
  const year = fiscalYearOf(context.today, context.fiscalYearStartMonth);
  const url = Object.fromEntries(
    fields
      .map((field) => [field.name, one(search[field.name])] as const)
      .filter(([, value]) => value !== undefined),
  ) as Record<string, string>;
  const values = initialParamValues(fields, url, {
    from: year.from,
    to: context.today,
    month: monthKeyOf(addMonths(context.today, -1)),
  });
  const shouldRun =
    one(search.run) === '1' && Object.keys(paramProblems(fields, values)).length === 0;
  const params = toReportParams(fields, values);
  const reporting = await getReporting();
  const outcome = shouldRun
    ? await reporting.useCases.runReport.execute(
        { reportId: descriptor.id, params },
        context.actor.ctx,
      )
    : null;
  const result = outcome?.ok ? outcome.value : null;
  const paths = financePaths(context.orgSlug).reports;
  const query = new URLSearchParams(toParamQuery(fields, values));
  const exportHref = (format: 'csv' | 'pdf') => {
    const exportQuery = new URLSearchParams(query);
    exportQuery.set('format', format);
    return `${paths.run(descriptor.id)}/export?${exportQuery.toString()}` as Route;
  };
  const cellOptions = { locale, yes: t('yes'), no: t('no') };

  return (
    <div className="grid gap-6">
      <Card>
        <CardContent className="pt-6">
          <ReportParametersForm
            fields={fields}
            initialValues={values}
            branches={valueOrFail(branches).map((branch) => ({ id: branch.id, name: branch.name }))}
          />
        </CardContent>
      </Card>
      {outcome !== null && !outcome.ok ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {t('runFailed')}
        </p>
      ) : null}
      {result === null ? (
        outcome === null ? (
          <p className="text-sm text-muted-foreground">{t('runHint')}</p>
        ) : null
      ) : (
        <section aria-label={title} className="grid gap-4">
          <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
            <SaveFilterButton orgSlug={context.orgSlug} reportId={descriptor.id} params={params} />
            {context.can.reportExport ? (
              <>
                <ScheduleReportButton
                  orgSlug={context.orgSlug}
                  reportId={descriptor.id}
                  reportTitle={title}
                  params={params}
                  timeZone={context.timeZone}
                />
                <Button asChild variant="outline" leadingIcon={<Download />}>
                  <a href={exportHref('csv')} download>
                    {t('toolbar.csv')}
                  </a>
                </Button>
                <Button asChild variant="outline" leadingIcon={<Download />}>
                  <a href={exportHref('pdf')} download>
                    {t('toolbar.pdf')}
                  </a>
                </Button>
                {/* TODO(later-xlsx-export): enable once reporting's XLSX renderer ships. */}
                <Button
                  variant="outline"
                  leadingIcon={<FileSpreadsheet />}
                  disabled
                  title={t('toolbar.comingSoon')}
                >
                  {t('toolbar.excel')}
                </Button>
              </>
            ) : null}
          </div>
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  {result.columns.map((column) => (
                    <TableHead
                      key={column.key}
                      className={
                        column.type === 'money' || column.type === 'integer' ? 'text-right' : ''
                      }
                    >
                      {column.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.rows.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={result.columns.length}
                      className="text-center text-sm text-muted-foreground"
                    >
                      {t('noEntries')}
                    </TableCell>
                  </TableRow>
                ) : (
                  result.rows.map((row, index) => (
                    // reason: report rows carry no identity; their position in the result is it.
                    <TableRow key={index}>
                      {result.columns.map((column) => {
                        const cell = resultCell(row[column.key] ?? null, column.type, cellOptions);
                        return (
                          <TableCell
                            key={column.key}
                            className={
                              column.type === 'money' || column.type === 'integer'
                                ? 'text-right tabular-nums'
                                : ''
                            }
                          >
                            {cell !== null && typeof cell === 'object' ? (
                              <MoneyText value={cell} />
                            ) : (
                              cell
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))
                )}
              </TableBody>
              {result.totals ? (
                <TableFooter>
                  <TableRow>
                    {result.columns.map((column) => {
                      const totals = result.totals ?? {};
                      const cell = resultCell(totals[column.key] ?? null, column.type, cellOptions);
                      return (
                        <TableCell
                          key={column.key}
                          className={
                            column.type === 'money' || column.type === 'integer'
                              ? 'text-right font-semibold'
                              : 'font-semibold'
                          }
                        >
                          {cell !== null && typeof cell === 'object' ? (
                            <MoneyText value={cell} emphasis="strong" />
                          ) : (
                            cell
                          )}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                </TableFooter>
              ) : null}
            </Table>
          </div>
        </section>
      )}
    </div>
  );
}
