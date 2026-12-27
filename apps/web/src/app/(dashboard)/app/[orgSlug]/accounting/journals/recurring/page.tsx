import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageShell } from '@/components/page-shell';
import { AccountingNav } from '@/features/accounting/components/accounting-nav';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { financePaths } from '@/features/accounting/shared/paths';
import { RecurringJournalsView } from '@/features/accounting/views/journal-entry-views';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.accounting.recurring');
  return { title: t('title') };
}

/** `/accounting/journals/recurring`: templates that post on a schedule (full plan). */
export default async function RecurringJournalsPage({
  params,
}: PageProps<'/app/[orgSlug]/accounting/journals/recurring'>) {
  const { orgSlug } = await params;
  const [context, t, tRoot, tJournals] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.recurring'),
    getTranslations('dashboard.accounting'),
    getTranslations('dashboard.accounting.journals'),
  ]);
  const paths = financePaths(orgSlug).accounting;
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      breadcrumbs={[
        { label: tRoot('title'), href: paths.overview() },
        { label: tJournals('title'), href: paths.journals() },
        { label: t('title') },
      ]}
      toolbar={<AccountingNav context={context} active="journals" />}
    >
      <PlanGate context={context} feature="accounting.full">
        <Suspense fallback={<ViewSkeleton rows={8} />}>
          <RecurringJournalsView context={context} />
        </Suspense>
      </PlanGate>
    </PageShell>
  );
}
