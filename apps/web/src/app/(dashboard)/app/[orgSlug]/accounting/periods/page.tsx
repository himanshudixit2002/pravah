import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageShell } from '@/components/page-shell';
import { AccountingNav } from '@/features/accounting/components/accounting-nav';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { financePaths } from '@/features/accounting/shared/paths';
import { PeriodsView } from '@/features/accounting/views/periods-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.accounting.periods');
  return { title: t('title') };
}

/** `/accounting/periods`: lock and unlock months, close fiscal years, import opening balances. */
export default async function PeriodsPage({
  params,
}: PageProps<'/app/[orgSlug]/accounting/periods'>) {
  const { orgSlug } = await params;
  const [context, t, tRoot] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.periods'),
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
      toolbar={<AccountingNav context={context} active="periods" />}
    >
      <PlanGate context={context} feature="accounting.full">
        <Suspense fallback={<ViewSkeleton rows={12} />}>
          <PeriodsView context={context} />
        </Suspense>
      </PlanGate>
    </PageShell>
  );
}
