import type { WidgetId } from '@pravah/reporting';
import { Badge } from '@pravah/ui-web';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { type ReactNode } from 'react';
import { PageShell } from '@/components/page-shell';
import { UsageMeters } from '@/features/billing/components/usage-meters';
import { HomeTasksCard } from '@/features/dashboard-home/home-tasks-card';
import { HomeWidgetBoard } from '@/features/dashboard-home/home-widget-board';
import { KpiCards } from '@/features/dashboard-home/kpi/kpi-cards';
import { loadHomePage } from '@/features/dashboard-home/load-home';
import { OnboardingChecklist } from '@/features/dashboard-home/onboarding-checklist';
import { PeriodPicker } from '@/features/dashboard-home/period-picker';
import { QuickActions } from '@/features/dashboard-home/quick-actions';
import {
  CampaignsList,
  DrawsList,
  LowStockList,
  TopCustomersList,
  TopProductsList,
} from '@/features/dashboard-home/widgets/lists';
import { SalesTrendChart } from '@/features/dashboard-home/widgets/sales-trend-chart';
import { WidgetCard } from '@/features/dashboard-home/widgets/widget-card';
import { dashboardBase } from '@/navigation/dashboard';
import { requireOrgActor } from '@/server/actor';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.dashboard.items');
  return { title: t('home') };
}

/**
 * `/app/[orgSlug]`: KPI cards against the previous period, the sales trend, rankings, low stock,
 * campaigns, draws, tasks and alerts and the onboarding checklist, as widgets each member can
 * rearrange; period in `?period=`, branch from the topbar switcher.
 */
export default async function DashboardHomePage({ params, searchParams }: PageProps<'/app/[orgSlug]'>) {
  const [{ orgSlug }, query] = await Promise.all([params, searchParams]);
  const requested = typeof query.period === 'string' ? query.period : null;
  const [data, actor, t, tWidgets] = await Promise.all([
    loadHomePage(orgSlug, requested),
    requireOrgActor(orgSlug),
    getTranslations('dashboard.home'),
    getTranslations('dashboard.home.widgets'),
  ]);
  const base = dashboardBase(orgSlug);
  const report = data.reporting;
  const widgets: Partial<Record<WidgetId, ReactNode>> = {
    tasks_alerts: (
      <HomeTasksCard
        orgSlug={orgSlug}
        tasks={data.tasks}
        timeZone={data.timeZone}
        canManageBilling={data.canManageBilling}
      />
    ),
  };
  if (data.checklist && !data.checklist.isComplete) {
    widgets.onboarding_checklist = <OnboardingChecklist orgSlug={orgSlug} checklist={data.checklist} />;
  }
  if (report?.kpis) widgets.kpi_cards = <KpiCards views={report.kpis} />;
  if (report?.trend) {
    widgets.sales_trend = (
      <WidgetCard title={tWidgets('sales_trend')} link={{ href: `${base}/reports`, label: t('viewReports') }}>
        <SalesTrendChart trend={report.trend} timeZone={data.timeZone} />
      </WidgetCard>
    );
  }
  if (report?.topProducts) {
    widgets.top_products = (
      <WidgetCard title={tWidgets('top_products')}>
        <TopProductsList data={report.topProducts} />
      </WidgetCard>
    );
  }
  if (report?.topCustomers) {
    widgets.top_customers = (
      <WidgetCard title={tWidgets('top_customers')}>
        <TopCustomersList data={report.topCustomers} names={report.customerNames} />
      </WidgetCard>
    );
  }
  if (report?.lowStock) {
    widgets.low_stock = (
      <WidgetCard title={tWidgets('low_stock')} link={{ href: `${base}/inventory`, label: t('viewAll') }}>
        <LowStockList data={report.lowStock} names={report.productNames} />
      </WidgetCard>
    );
  }
  if (report?.campaigns) {
    widgets.active_campaigns = (
      <WidgetCard title={tWidgets('active_campaigns')} link={{ href: `${base}/campaigns`, label: t('viewAll') }}>
        <CampaignsList data={report.campaigns} />
      </WidgetCard>
    );
  }
  if (report?.draws) {
    widgets.upcoming_draws = (
      <WidgetCard title={tWidgets('upcoming_draws')} link={{ href: `${base}/draws`, label: t('viewAll') }}>
        <DrawsList data={report.draws} timeZone={data.timeZone} />
      </WidgetCard>
    );
  }
  return (
    <PageShell
      title={t('title', { name: data.organizationName })}
      description={t('description')}
      badge={data.branchName ? <Badge variant="outline">{data.branchName}</Badge> : null}
      actions={report ? <PeriodPicker period={data.period} /> : null}
      toolbar={<QuickActions orgSlug={orgSlug} ctx={actor.ctx} />}
    >
      <div className="grid gap-6">
        {data.layout ? (
          <HomeWidgetBoard orgSlug={orgSlug} layout={data.layout} widgets={widgets} />
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            {Object.entries(widgets).map(([id, widget]) => (
              <div key={id}>{widget}</div>
            ))}
          </div>
        )}
        {data.usage ? (
          <WidgetCard
            title={t('usage.title')}
            link={data.canManageBilling ? { href: `${base}/billing`, label: t('usage.manage') } : undefined}
          >
            <UsageMeters usage={data.usage} />
          </WidgetCard>
        ) : null}
      </div>
    </PageShell>
  );
}
