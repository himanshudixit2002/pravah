import { LineChart } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { analyticsSeries, isQuietPeriod, localDateLabel } from '@/features/admin/model/analytics';
import { KpiGrid } from '@/features/admin/overview/kpi-grid';
import { LazyAnalyticsCharts } from '@/features/admin/overview/lazy-analytics-charts';
import { loadOverview } from '@/features/admin/overview/load-overview';
import { RangePicker } from '@/features/admin/overview/range-picker';
import { firstParam } from '@/features/admin/shared/search-params';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.admin.items');
  return { title: t('overview') };
}

/**
 * `/admin`: platform analytics (MRR, active businesses, GMV, campaign volume, signups) for the
 * period in the URL, from reporting's platform read models.
 */
export default async function AdminOverviewPage({ searchParams }: PageProps<'/admin'>) {
  const query = await searchParams;
  const [{ range, analytics }, t, tNav, locale] = await Promise.all([
    loadOverview(firstParam(query.range)),
    getTranslations('admin.overview'),
    getTranslations('nav.admin.items'),
    getLocale(),
  ]);
  return (
    <PageShell
      title={tNav('overview')}
      description={t('period', {
        from: localDateLabel(analytics.range.from, locale),
        to: localDateLabel(analytics.range.to, locale),
      })}
      actions={<RangePicker current={range} />}
    >
      <div className="grid gap-6">
        <KpiGrid analytics={analytics} />
        {isQuietPeriod(analytics) ? (
          <EmptyPageState
            icon={<LineChart />}
            title={t('quietTitle')}
            description={t('quietDescription')}
          />
        ) : (
          <LazyAnalyticsCharts series={analyticsSeries(analytics)} />
        )}
      </div>
    </PageShell>
  );
}
