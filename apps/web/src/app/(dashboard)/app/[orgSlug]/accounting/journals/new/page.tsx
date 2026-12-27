import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageShell } from '@/components/page-shell';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { financePaths } from '@/features/accounting/shared/paths';
import { NewJournalView } from '@/features/accounting/views/journal-entry-views';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.accounting.journals');
  return { title: t('newTitle') };
}

/** `/accounting/journals/new`: a manual journal with a live balance check (full plan). */
export default async function NewJournalPage({
  params,
}: PageProps<'/app/[orgSlug]/accounting/journals/new'>) {
  const { orgSlug } = await params;
  const [context, t, tRoot] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.journals'),
    getTranslations('dashboard.accounting'),
  ]);
  if (!context.can.post) notFound();
  const paths = financePaths(orgSlug).accounting;
  return (
    <PageShell
      title={t('newTitle')}
      description={t('newDescription')}
      breadcrumbs={[
        { label: tRoot('title'), href: paths.overview() },
        { label: t('title'), href: paths.journals() },
        { label: t('newTitle') },
      ]}
    >
      <PlanGate context={context} feature="accounting.full">
        <Suspense fallback={<ViewSkeleton rows={10} />}>
          <NewJournalView context={context} />
        </Suspense>
      </PlanGate>
    </PageShell>
  );
}
