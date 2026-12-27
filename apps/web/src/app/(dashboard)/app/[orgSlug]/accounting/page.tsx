import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageShell } from '@/components/page-shell';
import { AccountingNav } from '@/features/accounting/components/accounting-nav';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { OverviewView } from '@/features/accounting/views/overview-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.accounting');
  return { title: t('title') };
}

/** `/accounting`: balances, aging, what needs attention and recent journals. */
export default async function AccountingPage({ params }: PageProps<'/app/[orgSlug]/accounting'>) {
  const { orgSlug } = await params;
  const [context, t] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting'),
  ]);
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      toolbar={<AccountingNav context={context} active="overview" />}
    >
      <PlanGate context={context} feature="accounting.basic">
        <Suspense fallback={<ViewSkeleton cards={4} />}>
          <OverviewView context={context} />
        </Suspense>
      </PlanGate>
    </PageShell>
  );
}
