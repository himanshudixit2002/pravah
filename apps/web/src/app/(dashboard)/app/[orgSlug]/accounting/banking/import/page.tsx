import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { z } from 'zod';
import { PageShell } from '@/components/page-shell';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { financePaths } from '@/features/accounting/shared/paths';
import { ImportStatementView } from '@/features/accounting/views/banking-views';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.accounting.import');
  return { title: t('title') };
}

/** `/accounting/banking/import`: the CSV statement wizard (`bank.reconcile`, full plan). */
export default async function ImportStatementPage({
  params,
  searchParams,
}: PageProps<'/app/[orgSlug]/accounting/banking/import'>) {
  const [{ orgSlug }, query] = await Promise.all([params, searchParams]);
  const [context, t, tRoot, tBanking] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.import'),
    getTranslations('dashboard.accounting'),
    getTranslations('dashboard.accounting.banking'),
  ]);
  if (!context.can.reconcile) notFound();
  const requested = z.uuid().safeParse(query.bankAccountId);
  const paths = financePaths(orgSlug).accounting;
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      breadcrumbs={[
        { label: tRoot('title'), href: paths.overview() },
        { label: tBanking('title'), href: paths.banking() },
        { label: t('title') },
      ]}
    >
      <PlanGate context={context} feature="accounting.full">
        <Suspense fallback={<ViewSkeleton rows={6} />}>
          <ImportStatementView
            context={context}
            bankAccountId={requested.success ? requested.data : null}
          />
        </Suspense>
      </PlanGate>
    </PageShell>
  );
}
