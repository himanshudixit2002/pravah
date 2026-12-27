import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageShell } from '@/components/page-shell';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { requireFinancePage } from '@/features/accounting/server/page';
import { financePaths } from '@/features/accounting/shared/paths';
import { loadDescriptor, ReportRunView } from '@/features/reports/views/report-run-view';

type Props = PageProps<'/app/[orgSlug]/reports/run/[reportId]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { orgSlug, reportId } = await params;
  const context = await requireFinancePage(orgSlug, 'reports');
  const { title } = await loadDescriptor(context, decodeURIComponent(reportId));
  return { title };
}

/** `/reports/run/[reportId]`: any registered report through its generated parameter form. */
export default async function RunReportPage({ params, searchParams }: Props) {
  const [{ orgSlug, reportId }, search] = await Promise.all([params, searchParams]);
  const [context, t] = await Promise.all([
    requireFinancePage(orgSlug, 'reports'),
    getTranslations('dashboard.reports'),
  ]);
  const { descriptor, title, description } = await loadDescriptor(
    context,
    decodeURIComponent(reportId),
  );
  return (
    <PageShell
      title={title}
      description={description ?? undefined}
      breadcrumbs={[
        { label: t('title'), href: financePaths(orgSlug).reports.center() },
        { label: title },
      ]}
    >
      <Suspense key={JSON.stringify(search)} fallback={<ViewSkeleton rows={10} />}>
        <ReportRunView context={context} descriptor={descriptor} title={title} search={search} />
      </Suspense>
    </PageShell>
  );
}
