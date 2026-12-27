import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { z } from 'zod';
import { PageShell } from '@/components/page-shell';
import { AccountingNav } from '@/features/accounting/components/accounting-nav';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { financePaths } from '@/features/accounting/shared/paths';
import { BudgetsView } from '@/features/accounting/views/planning-views';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.accounting.budgets');
  return { title: t('title') };
}

/** `/accounting/budgets`: monthly budgets against actuals (advanced plan). */
export default async function BudgetsPage({
  params,
  searchParams,
}: PageProps<'/app/[orgSlug]/accounting/budgets'>) {
  const [{ orgSlug }, query] = await Promise.all([params, searchParams]);
  const [context, t, tRoot] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.budgets'),
    getTranslations('dashboard.accounting'),
  ]);
  const fiscalYearId = z.uuid().safeParse(query.fy);
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      breadcrumbs={[
        { label: tRoot('title'), href: financePaths(orgSlug).accounting.overview() },
        { label: t('title') },
      ]}
      toolbar={<AccountingNav context={context} active="budgets" />}
    >
      <PlanGate context={context} feature="accounting.advanced">
        <Suspense fallback={<ViewSkeleton rows={10} />}>
          <BudgetsView
            context={context}
            fiscalYearId={fiscalYearId.success ? fiscalYearId.data : null}
          />
        </Suspense>
      </PlanGate>
    </PageShell>
  );
}
