import { type ReportDescriptorDto } from '@pravah/reporting';
import { Badge } from '@pravah/ui-web/components/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { ChartColumn, FileText, Lock, Percent } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { type Messages } from '@/i18n/messages';
import { valueOrNull } from '@/features/accounting/server/results';
import { type FinanceContext } from '@/features/accounting/server/scope';
import { financePaths } from '@/features/accounting/shared/paths';
import { SavedFiltersPanel } from '../components/saved-filters-panel';
import { SchedulesPanel } from '../components/schedules-panel';
import {
  DEDICATED_REPORTS,
  REPORT_CATEGORIES,
  reportMessageKey,
  type ReportCategory,
} from '../model/report-catalog';
import { FINANCE_REPORT_IDS } from '../server/finance-reports';
import { REPORT_FEATURE } from '../server/report-loaders';
import { getReporting } from '../server/reporting';

type CatalogKey = keyof Messages['dashboard']['reports']['catalog'];

interface CenterItem {
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  readonly href: Route;
  readonly locked: boolean;
}

/**
 * Every report the member may run, by category: finance reports open their dedicated page, the
 * other registered reports (sales, stock, customers, campaigns) open the generic runner. Below,
 * the member's saved filters and, for exporters, the scheduled email deliveries.
 */
export async function ReportCenterView({ context }: { readonly context: FinanceContext }) {
  const [t, tTitles, tCatalog, reporting] = await Promise.all([
    getTranslations('dashboard.reports'),
    getTranslations('dashboard.reports.titles'),
    getTranslations('dashboard.reports.catalog'),
    getReporting(),
  ]);
  const ctx = context.actor.ctx;
  const [registered, filters, schedules] = await Promise.all([
    reporting.queries.listReports.execute({}, ctx),
    reporting.queries.listSavedFilters.execute({}, ctx),
    context.can.reportExport
      ? reporting.queries.listReportSchedules.execute(ctx)
      : Promise.resolve(null),
  ]);
  const paths = financePaths(context.orgSlug).reports;
  const describe = (descriptor: ReportDescriptorDto) => {
    const key = reportMessageKey(descriptor.id) as CatalogKey;
    return tCatalog.has(`${key}.title`)
      ? { title: tCatalog(`${key}.title`), description: tCatalog(`${key}.description`) }
      : { title: descriptor.title, description: descriptor.description };
  };

  const byCategory = new Map<ReportCategory, CenterItem[]>(REPORT_CATEGORIES.map((c) => [c, []]));
  for (const report of DEDICATED_REPORTS) {
    byCategory.get(report.category)?.push({
      id: report.key,
      title: tTitles(report.key),
      description: t(`descriptions.${report.key}`),
      href: paths.report(report.key),
      locked: !context.features[REPORT_FEATURE[report.key]],
    });
  }
  byCategory.get('tax')?.push({
    id: 'gst',
    title: t('gstCard.title'),
    description: t('gstCard.description'),
    href: financePaths(context.orgSlug).gst(),
    locked: !context.features['accounting.full'],
  });
  const descriptors = valueOrNull(registered) ?? [];
  for (const descriptor of descriptors) {
    if (FINANCE_REPORT_IDS[descriptor.id] !== undefined) continue;
    const text = describe(descriptor);
    byCategory.get(descriptor.category)?.push({
      id: descriptor.id,
      title: text.title,
      description: text.description,
      href: paths.run(descriptor.id),
      locked: false,
    });
  }

  const titleOf = (reportId: string) => {
    const dedicated = FINANCE_REPORT_IDS[reportId];
    if (dedicated) return tTitles(dedicated);
    const descriptor = descriptors.find((candidate) => candidate.id === reportId);
    return descriptor ? describe(descriptor).title : reportId;
  };

  return (
    <div className="grid gap-8">
      {registered.ok ? null : (
        <p className="rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
          {t('registryUnavailable')}
        </p>
      )}
      {REPORT_CATEGORIES.map((category) => {
        const items = byCategory.get(category) ?? [];
        if (items.length === 0) return null;
        return (
          <section key={category} aria-labelledby={`reports-${category}`} className="grid gap-3">
            <h2 id={`reports-${category}`} className="text-base font-semibold">
              {t(`categories.${category}`)}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((item) => (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    className="group block h-full rounded-xl focus-visible:outline-none"
                  >
                    <Card className="h-full transition-[border-color,box-shadow] duration-fast group-hover:border-primary/40 group-hover:shadow-md group-focus-visible:ring-2 group-focus-visible:ring-ring">
                      <CardHeader className="flex flex-row items-start gap-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                          {item.id === 'gst' ? (
                            <Percent aria-hidden="true" className="size-4" />
                          ) : category === 'accounting' ? (
                            <FileText aria-hidden="true" className="size-4" />
                          ) : (
                            <ChartColumn aria-hidden="true" className="size-4" />
                          )}
                        </span>
                        <div className="grid gap-1">
                          <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
                            {item.title}
                            {item.locked ? (
                              <Badge variant="secondary" size="sm" icon={<Lock />}>
                                {t('upgrade')}
                              </Badge>
                            ) : null}
                          </CardTitle>
                          {item.description ? (
                            <p className="text-sm text-muted-foreground">{item.description}</p>
                          ) : null}
                        </div>
                      </CardHeader>
                      <CardContent />
                    </Card>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('savedFilters.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <SavedFiltersPanel
              orgSlug={context.orgSlug}
              filters={(valueOrNull(filters) ?? []).map((filter) => ({
                id: filter.id,
                name: filter.name,
                reportTitle: titleOf(filter.reportId),
                href: filterHref(context.orgSlug, filter.reportId, filter.params),
              }))}
            />
          </CardContent>
        </Card>
        {schedules ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('schedules.title')}</CardTitle>
            </CardHeader>
            <CardContent>
              <SchedulesPanel
                orgSlug={context.orgSlug}
                schedules={(valueOrNull(schedules) ?? []).map((schedule) => ({
                  ...schedule,
                  reportTitle: titleOf(schedule.reportId),
                }))}
              />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

/** A saved filter reopens its report with the saved parameters (and runs it). */
export function filterHref(
  orgSlug: string,
  reportId: string,
  params: Readonly<Record<string, unknown>>,
): Route {
  const paths = financePaths(orgSlug).reports;
  const dedicated = FINANCE_REPORT_IDS[reportId];
  // Dedicated pages name the branch and account parameters `branch` and `account` in their URL.
  const rename = (key: string) =>
    dedicated && key === 'branchId' ? 'branch' : dedicated && key === 'accountId' ? 'account' : key;
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      query[rename(key)] = String(value);
    }
  }
  if (dedicated) return paths.report(dedicated, query);
  const search = new URLSearchParams({ ...query, run: '1' }).toString();
  return `${paths.run(reportId)}?${search}` as Route;
}
