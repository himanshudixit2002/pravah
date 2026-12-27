import { Button } from '@pravah/ui-web/components/button';
import { Plus, Repeat } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageShell } from '@/components/page-shell';
import { AccountingNav } from '@/features/accounting/components/accounting-nav';
import { TallyExportButton } from '@/features/accounting/components/tally-export-button';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { fiscalYearOf, isIsoDate } from '@/features/accounting/shared/dates';
import { financePaths } from '@/features/accounting/shared/paths';
import { JournalsView } from '@/features/accounting/views/journals-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.accounting.journals');
  return { title: t('title') };
}

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** `/accounting/journals`: every journal with filters, plus new, recurring and Tally export. */
export default async function JournalsPage({
  params,
  searchParams,
}: PageProps<'/app/[orgSlug]/accounting/journals'>) {
  const [{ orgSlug }, query] = await Promise.all([params, searchParams]);
  const [context, t, tRoot] = await Promise.all([
    requireFinancePage(orgSlug),
    getTranslations('dashboard.accounting.journals'),
    getTranslations('dashboard.accounting'),
  ]);
  const paths = financePaths(orgSlug).accounting;
  const full = context.features['accounting.full'];
  const year = fiscalYearOf(context.today, context.fiscalYearStartMonth);
  const from = one(query.from);
  const to = one(query.to);
  const exportRange = {
    from: isIsoDate(from) ? from : year.from,
    to: isIsoDate(to) ? to : context.today,
  };
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      breadcrumbs={[{ label: tRoot('title'), href: paths.overview() }, { label: t('title') }]}
      toolbar={<AccountingNav context={context} active="journals" />}
      actions={
        <>
          {full && context.can.view ? (
            <TallyExportButton orgSlug={orgSlug} range={exportRange} />
          ) : null}
          <Button asChild variant="outline" leadingIcon={<Repeat />}>
            <Link href={paths.recurring()}>{t('recurring')}</Link>
          </Button>
          {context.can.post ? (
            <Button asChild leadingIcon={<Plus />}>
              <Link href={paths.newJournal()}>{t('new')}</Link>
            </Button>
          ) : null}
        </>
      }
    >
      <PlanGate context={context} feature="accounting.basic">
        <Suspense fallback={<ViewSkeleton rows={12} />}>
          <JournalsView
            context={context}
            query={{
              status: one(query.status),
              source: one(query.source),
              from,
              to,
              cursor: one(query.cursor),
            }}
          />
        </Suspense>
      </PlanGate>
    </PageShell>
  );
}
