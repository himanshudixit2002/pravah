import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageShell } from '@/components/page-shell';
import { AccountingNav } from '@/features/accounting/components/accounting-nav';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { financePaths } from '@/features/accounting/shared/paths';
import { LedgersView } from '@/features/accounting/views/ledgers-views';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.accounting.ledgers');
  return { title: t('title') };
}

/** `/accounting/ledgers?party=customer|vendor`: aging per party with statements. */
export default async function LedgersPage({
  params,
  searchParams,
}: PageProps<'/app/[orgSlug]/accounting/ledgers'>) {
  const [{ orgSlug }, query] = await Promise.all([params, searchParams]);
  const [context, t, tRoot] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.ledgers'),
    getTranslations('dashboard.accounting'),
  ]);
  const partyType = query.party === 'vendor' ? 'vendor' : 'customer';
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      breadcrumbs={[
        { label: tRoot('title'), href: financePaths(orgSlug).accounting.overview() },
        { label: t('title') },
      ]}
      toolbar={<AccountingNav context={context} active="ledgers" />}
    >
      <PlanGate context={context} feature="accounting.basic">
        <Suspense fallback={<ViewSkeleton rows={10} />}>
          <LedgersView context={context} partyType={partyType} />
        </Suspense>
      </PlanGate>
    </PageShell>
  );
}
