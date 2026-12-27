import 'server-only';
import { type UsageSummaryDto } from '@pravah/billing-plans';
import { asId, hasPermission, ok, type DomainError, type Result } from '@pravah/kernel';
import { type OnboardingChecklistDto } from '@pravah/organizations';
import {
  isPeriod,
  type ActiveCampaignsDto,
  type LowStockDto,
  type Period,
  type SalesTrendDto,
  type TopCustomersDto,
  type TopProductsDto,
  type UpcomingDrawsDto,
  type WidgetLayoutDto,
} from '@pravah/reporting';
import { requireOrgActor } from '@/server/actor';
import { getSelectedBranchId } from '@/server/branch-selection';
import { getContainer } from '@/server/container';
import { homeTasks, type HomeTask } from './home-tasks';
import { toKpiView, type KpiView } from './kpi/kpi-view';

export const DEFAULT_PERIOD: Period = '30d';
const LIST_LIMIT = 5;

export interface ReportingWidgets {
  readonly kpis: readonly KpiView[] | null;
  readonly trend: SalesTrendDto | null;
  readonly topProducts: TopProductsDto | null;
  readonly topCustomers: TopCustomersDto | null;
  readonly customerNames: Readonly<Record<string, string>>;
  readonly lowStock: LowStockDto | null;
  readonly productNames: Readonly<Record<string, string>>;
  readonly campaigns: ActiveCampaignsDto | null;
  readonly draws: UpcomingDrawsDto | null;
}

export interface HomePageData {
  readonly organizationName: string;
  readonly timeZone: string;
  readonly period: Period;
  readonly branchName: string | null;
  readonly checklist: OnboardingChecklistDto | null;
  readonly usage: UsageSummaryDto | null;
  readonly tasks: readonly HomeTask[];
  readonly canManageBilling: boolean;
  readonly layout: WidgetLayoutDto | null;
  /** `null` for members without `report.view`. */
  readonly reporting: ReportingWidgets | null;
}

function granularityFor(period: Period): 'day' | 'week' | 'month' {
  if (period === 'ytd') return 'month';
  return period === 'qtd' ? 'week' : 'day';
}

/**
 * Dashboard home: reporting's read models (KPIs, trend, rankings, low stock, campaigns, draws,
 * tasks and alerts, the member's layout) plus onboarding, plan usage, subscription and pending
 * invitations, all read in parallel. Each widget degrades on its own: a failed read hides that
 * widget and is logged, it never takes the page down.
 */
export async function loadHomePage(orgSlug: string, requestedPeriod: string | null): Promise<HomePageData> {
  const [actor, container] = await Promise.all([requireOrgActor(orgSlug), getContainer()]);
  const { ctx } = actor;
  const { organizations, billing, platform, reporting } = container;
  const period: Period = isPeriod(requestedPeriod) ? requestedPeriod : DEFAULT_PERIOD;
  const canReport = hasPermission(ctx, 'report.view');
  const value = <T,>(widget: string, result: Result<T, DomainError>): T | null => {
    if (result.ok) return result.value;
    platform.logger.warn('dashboard home widget unavailable', { widget, code: result.error.code });
    return null;
  };

  const branches = await organizations.queries.listBranches.execute(ctx);
  const branchList = branches.ok ? branches.value : [];
  const branchId = await getSelectedBranchId(actor.organization.id, branchList.map((b) => b.id));
  const scope = { branchId };
  const skip = Promise.resolve(ok(null));

  const [checklist, usage, subscription, invites, layout, kpis, trend, products, customers, stock, campaigns, draws, operations] =
    await Promise.all([
      organizations.queries.getOnboardingChecklist.execute(ctx),
      billing.getUsageSummary.execute({}, ctx),
      billing.getSubscription.execute({}, ctx),
      hasPermission(ctx, 'team.manage') ? organizations.queries.listInvites.execute(ctx) : skip,
      reporting.queries.getWidgetLayout.execute(ctx),
      canReport ? reporting.queries.getDashboardKpis.execute({ period, ...scope }, ctx) : skip,
      canReport
        ? reporting.queries.getSalesTrend.execute({ period, ...scope, granularity: granularityFor(period) }, ctx)
        : skip,
      canReport ? reporting.queries.getTopProducts.execute({ period, ...scope, limit: LIST_LIMIT }, ctx) : skip,
      canReport ? reporting.queries.getTopCustomers.execute({ period, ...scope, limit: LIST_LIMIT }, ctx) : skip,
      canReport ? reporting.queries.getLowStock.execute({ ...scope, limit: LIST_LIMIT }, ctx) : skip,
      canReport ? reporting.queries.getActiveCampaignsSummary.execute({ limit: LIST_LIMIT }, ctx) : skip,
      canReport ? reporting.queries.getUpcomingDraws.execute({ limit: LIST_LIMIT }, ctx) : skip,
      canReport ? reporting.queries.getTasksAndAlerts.execute(scope, ctx) : skip,
    ]);

  const kpiData = value('kpis', kpis);
  const customerData = value('top_customers', customers);
  const stockData = value('low_stock', stock);
  const [customerNames, productNames] = await Promise.all([
    namesOfCustomers(container, actor.organization.id, customerData),
    namesOfProducts(container, ctx, stockData),
  ]);

  return {
    organizationName: actor.organization.displayName,
    timeZone: actor.organization.timezone,
    period,
    branchName: branchList.find((branch) => branch.id === branchId)?.name ?? null,
    checklist: value('onboarding', checklist),
    usage: value('usage', usage),
    tasks: homeTasks({
      now: platform.clock.now(),
      usage: usage.ok ? usage.value : null,
      subscription: subscription.ok ? subscription.value : null,
      checklist: checklist.ok ? checklist.value : null,
      pendingInvites: invites.ok && invites.value !== null ? invites.value.length : null,
      operations: value('tasks_alerts', operations),
    }),
    canManageBilling: hasPermission(ctx, 'billing.manage'),
    layout: value('layout', layout),
    reporting: canReport
      ? {
          kpis: kpiData ? kpiData.cards.map((card) => toKpiView(card, kpiData.currency)) : null,
          trend: value('sales_trend', trend),
          topProducts: value('top_products', products),
          topCustomers: customerData,
          customerNames,
          lowStock: stockData,
          productNames,
          campaigns: value('active_campaigns', campaigns),
          draws: value('upcoming_draws', draws),
        }
      : null,
  };
}

type HomeContainer = Awaited<ReturnType<typeof getContainer>>;

/** Customer names for the ranking, through the member's RLS session (needs `customer.view`). */
async function namesOfCustomers(
  container: HomeContainer,
  organizationId: string,
  data: TopCustomersDto | null,
): Promise<Record<string, string>> {
  if (!data || data.items.length === 0) return {};
  const found = await container.customers.deps.customers.findByIds(
    asId<'OrganizationId'>(organizationId),
    data.items.map((item) => asId<'CustomerId'>(item.customerId)),
  );
  if (!found.ok) return {};
  return Object.fromEntries(found.value.map((customer) => [customer.id, customer.snapshot().displayName]));
}

/** Product names for low-stock rows from catalog snapshots (needs `product.view`). */
async function namesOfProducts(
  container: HomeContainer,
  ctx: Parameters<HomeContainer['catalog']['getSnapshots']['execute']>[1],
  data: LowStockDto | null,
): Promise<Record<string, string>> {
  const variantIds = [...new Set((data?.items ?? []).flatMap((item) => (item.variantId ? [item.variantId] : [])))];
  if (variantIds.length === 0) return {};
  const found = await container.catalog.getSnapshots.execute({ variantIds }, ctx);
  if (!found.ok) return {};
  return Object.fromEntries(found.value.map((snapshot) => [snapshot.variantId, snapshot.displayName]));
}
