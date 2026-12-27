import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageShell } from '@/components/page-shell';
import { AccountingNav } from '@/features/accounting/components/accounting-nav';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { financePaths } from '@/features/accounting/shared/paths';
import { ChartView } from '@/features/accounting/views/chart-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.accounting.chart');
  return { title: t('title') };
}

/** `/accounting/chart`: the chart of accounts tree, custom accounts and templates. */
export default async function ChartPage({ params }: PageProps<'/app/[orgSlug]/accounting/chart'>) {
  const { orgSlug } = await params;
  const [context, t, tRoot] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.chart'),
    getTranslations('dashboard.accounting'),
  ]);
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      breadcrumbs={[
        { label: tRoot('title'), href: financePaths(orgSlug).accounting.overview() },
        { label: t('title') },
      ]}
      toolbar={<AccountingNav context={context} active="chart" />}
    >
      <PlanGate context={context} feature="accounting.basic">
        <Suspense fallback={<ViewSkeleton rows={12} />}>
          <ChartView context={context} />
        </Suspense>
      </PlanGate>
    </PageShell>
  );
}
