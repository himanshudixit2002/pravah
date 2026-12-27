import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageShell } from '@/components/page-shell';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { financePaths, isReportKey } from '@/features/accounting/shared/paths';
import { REPORT_FEATURE } from '@/features/reports/server/report-loaders';
import { ReportPageView } from '@/features/reports/views/report-page-view';

type Props = PageProps<'/app/[orgSlug]/reports/[reportKey]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { reportKey } = await params;
  if (!isReportKey(reportKey)) return {};
  const t = await getTranslations('dashboard.reports.titles');
  return { title: t(reportKey) };
}

/**
 * `/reports/[reportKey]`: a finance report with its own layout (P&L, balance sheet, cash flow,
 * trial balance, general ledger, day book, registers, tax summary, expenses, aging).
 */
export default async function ReportPage({ params, searchParams }: Props) {
  const [{ orgSlug, reportKey }, search] = await Promise.all([params, searchParams]);
  if (!isReportKey(reportKey)) notFound();
  const [context, t, tTitles] = await Promise.all([
    requireFinancePage(orgSlug, 'reports'),
    getTranslations('dashboard.reports'),
    getTranslations('dashboard.reports.titles'),
  ]);
  if (!context.can.view) notFound();
  return (
    <PageShell
      title={tTitles(reportKey)}
      description={t(`descriptions.${reportKey}`)}
      breadcrumbs={[
        { label: t('title'), href: financePaths(orgSlug).reports.center() },
        { label: tTitles(reportKey) },
      ]}
    >
      <PlanGate context={context} feature={REPORT_FEATURE[reportKey]}>
        <Suspense key={JSON.stringify(search)} fallback={<ViewSkeleton cards={3} rows={12} />}>
          <ReportPageView context={context} reportKey={reportKey} search={search} />
        </Suspense>
      </PlanGate>
    </PageShell>
  );
}
