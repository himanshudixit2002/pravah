import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageShell } from '@/components/page-shell';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { requireFinancePage } from '@/features/accounting/server/page';
import { ReportCenterView } from '@/features/reports/views/report-center-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.reports');
  return { title: t('title') };
}

/** `/reports`: the report center (every registered report, saved filters, schedules). */
export default async function ReportsPage({ params }: PageProps<'/app/[orgSlug]/reports'>) {
  const { orgSlug } = await params;
  const [context, t] = await Promise.all([
    requireFinancePage(orgSlug, 'reports'),
    getTranslations('dashboard.reports'),
  ]);
  return (
    <PageShell title={t('title')} description={t('description')}>
      <Suspense fallback={<ViewSkeleton cards={6} rows={6} />}>
        <ReportCenterView context={context} />
      </Suspense>
    </PageShell>
  );
}
