import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { PageShell } from '@/components/page-shell';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { financePaths } from '@/features/accounting/shared/paths';
import { JournalDetailView, loadJournal } from '@/features/accounting/views/journal-detail-view';

type Props = PageProps<'/app/[orgSlug]/accounting/journals/[journalId]'>;

const JournalIdSchema = z.uuid();

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { orgSlug, journalId } = await params;
  if (!JournalIdSchema.safeParse(journalId).success) return {};
  const [context, t] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.journals'),
  ]);
  const journal = await loadJournal(context, journalId);
  return { title: journal.number ?? t('unnumbered') };
}

/** `/accounting/journals/[journalId]`: one journal, its lines and its review actions. */
export default async function JournalPage({ params }: Props) {
  const { orgSlug, journalId } = await params;
  if (!JournalIdSchema.safeParse(journalId).success) notFound();
  const [context, t, tRoot] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.journals'),
    getTranslations('dashboard.accounting'),
  ]);
  const journal = await loadJournal(context, journalId);
  const paths = financePaths(orgSlug).accounting;
  const title = journal.number ?? t('unnumbered');
  return (
    <PageShell
      title={title}
      description={journal.narration}
      breadcrumbs={[
        { label: tRoot('title'), href: paths.overview() },
        { label: t('title'), href: paths.journals() },
        { label: title },
      ]}
    >
      <PlanGate context={context} feature="accounting.basic">
        <JournalDetailView context={context} journal={journal} />
      </PlanGate>
    </PageShell>
  );
}
