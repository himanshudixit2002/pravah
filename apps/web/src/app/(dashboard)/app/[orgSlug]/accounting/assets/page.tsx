import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageShell } from '@/components/page-shell';
import { AccountingNav } from '@/features/accounting/components/accounting-nav';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { financePaths } from '@/features/accounting/shared/paths';
import { AssetsView } from '@/features/accounting/views/planning-views';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.accounting.assets');
  return { title: t('title') };
}

/** `/accounting/assets`: the fixed-asset register and depreciation runs (advanced plan). */
export default async function AssetsPage({
  params,
}: PageProps<'/app/[orgSlug]/accounting/assets'>) {
  const { orgSlug } = await params;
  const [context, t, tRoot] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.assets'),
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
      toolbar={<AccountingNav context={context} active="assets" />}
    >
      <PlanGate context={context} feature="accounting.advanced">
        <Suspense fallback={<ViewSkeleton rows={8} />}>
          <AssetsView context={context} />
        </Suspense>
      </PlanGate>
    </PageShell>
  );
}
