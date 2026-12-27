import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageShell } from '@/components/page-shell';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { GST_TABS, type GstTab } from '@/features/gst/components/gst-tabs';
import { readGstPeriod } from '@/features/gst/model/gst-views';
import { GstView } from '@/features/gst/views/gst-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.gst');
  return { title: t('title') };
}

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

function isTab(value: string | undefined): value is GstTab {
  return value !== undefined && (GST_TABS as readonly string[]).includes(value);
}

/** `/gst?period=YYYY-MM&tab=…`: GSTR-1, GSTR-3B, HSN summary and the filing checklist. */
export default async function GstPage({ params, searchParams }: PageProps<'/app/[orgSlug]/gst'>) {
  const [{ orgSlug }, query] = await Promise.all([params, searchParams]);
  const [context, t] = await Promise.all([
    requireFinancePage(orgSlug, 'gst'),
    getTranslations('dashboard.gst'),
  ]);
  const period = readGstPeriod(one(query.period), context.today);
  const tab = one(query.tab);
  return (
    <PageShell title={t('title')} description={t('description')}>
      <PlanGate context={context} feature="accounting.full">
        <Suspense key={period} fallback={<ViewSkeleton cards={4} rows={10} />}>
          <GstView context={context} period={period} tab={isTab(tab) ? tab : 'gstr1'} />
        </Suspense>
      </PlanGate>
    </PageShell>
  );
}
