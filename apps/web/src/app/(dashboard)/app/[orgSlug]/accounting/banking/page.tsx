import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { UpgradePrompt } from '@/components/dashboard/upgrade-prompt';
import { PageShell } from '@/components/page-shell';
import { AccountingNav } from '@/features/accounting/components/accounting-nav';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { financePaths } from '@/features/accounting/shared/paths';
import { BankingView } from '@/features/accounting/views/banking-views';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.accounting.banking');
  return { title: t('title') };
}

/**
 * `/accounting/banking`: bank, UPI and petty-cash accounts on every plan; statement import,
 * reconciliation, transfers and rules come with full accounting (upgrade prompt below otherwise).
 */
export default async function BankingPage({
  params,
}: PageProps<'/app/[orgSlug]/accounting/banking'>) {
  const { orgSlug } = await params;
  const [context, t, tRoot] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.banking'),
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
      toolbar={<AccountingNav context={context} active="banking" />}
    >
      <PlanGate context={context} feature="accounting.basic">
        <div className="grid gap-8">
          <Suspense fallback={<ViewSkeleton cards={3} rows={6} />}>
            <BankingView context={context} />
          </Suspense>
          {context.features['accounting.full'] ? null : (
            <UpgradePrompt
              orgSlug={orgSlug}
              target={{ kind: 'feature', feature: 'accounting.full' }}
            />
          )}
        </div>
      </PlanGate>
    </PageShell>
  );
}
