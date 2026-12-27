import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { z } from 'zod';
import { UpgradePrompt } from '@/components/dashboard/upgrade-prompt';
import { PageShell } from '@/components/page-shell';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { financePaths } from '@/features/accounting/shared/paths';
import { loadBankAccountName, ReconcileView } from '@/features/accounting/views/banking-views';

type Props = PageProps<'/app/[orgSlug]/accounting/banking/[accountId]/reconcile'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { orgSlug, accountId } = await params;
  if (!z.uuid().safeParse(accountId).success) return {};
  const [context, t] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.reconcile'),
  ]);
  return { title: t('title', { name: await loadBankAccountName(context, accountId) }) };
}

/** `/accounting/banking/[accountId]/reconcile`: statement lines against the ledger. */
export default async function ReconcilePage({ params }: Props) {
  const { orgSlug, accountId } = await params;
  if (!z.uuid().safeParse(accountId).success) notFound();
  const [context, t, tRoot, tBanking] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.reconcile'),
    getTranslations('dashboard.accounting'),
    getTranslations('dashboard.accounting.banking'),
  ]);
  const name = await loadBankAccountName(context, accountId);
  const paths = financePaths(orgSlug).accounting;
  return (
    <PageShell
      title={t('title', { name })}
      description={t('description')}
      breadcrumbs={[
        { label: tRoot('title'), href: paths.overview() },
        { label: tBanking('title'), href: paths.banking() },
        { label: name },
      ]}
    >
      <PlanGate context={context} feature="accounting.basic">
        <div className="grid gap-8">
          <Suspense fallback={<ViewSkeleton cards={4} rows={10} />}>
            <ReconcileView context={context} bankAccountId={accountId} />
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
