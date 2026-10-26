import { ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import {
  GetDashboardKpisInputSchema,
  type DashboardKpisDto,
  type GetDashboardKpisInput,
} from '../../contracts/kpis';
import { type AgingKind } from '../../domain/aging';
import { todayIn } from '../../domain/calendar';
import { assembleKpiCards, type BalancePair } from '../../domain/kpi';
import { type LocalDate } from '../../domain/local-date';
import { resolvePeriod } from '../../domain/period';
import { requireReportAccess, resolveScope } from '../access';
import { type ReportingDeps } from '../deps';
import { toKpiCardDto } from '../dto';
import { parseInput } from '../validate';

type Deps = Pick<ReportingDeps, 'dashboard' | 'cashPosition' | 'calendar'>;

/**
 * KPI cards for a period compared with the previous one: everything comes from read models
 * (daily sales and costs, nightly ageing snapshots), so nothing heavy runs on page load.
 */
export class GetDashboardKpisQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: GetDashboardKpisInput, ctx: ActorContext): AsyncResult<DashboardKpisDto> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(GetDashboardKpisInputSchema, input);
    if (!parsed.ok) return parsed;
    const scope = resolveScope(ctx, parsed.value.branchId);
    if (!scope.ok) return scope;
    const { calendar } = this.deps;
    const today = parsed.value.asOf ?? todayIn(calendar, ctx.clock);
    const ranges = resolvePeriod(parsed.value.period, today, calendar.fiscalYearStartMonth);
    const totals = await this.deps.dashboard.kpiTotals({
      organizationId: org.value,
      scope: scope.value,
      current: ranges.current,
      previous: ranges.previous,
    });
    if (!totals.ok) return totals;
    const organizationLevel = scope.value.kind === 'organization';
    const [receivables, payables, cash] = organizationLevel
      ? await Promise.all([
          this.balance(org.value, 'receivable', ranges.current.to, ranges.previous.to),
          this.balance(org.value, 'payable', ranges.current.to, ranges.previous.to),
          this.cash(org.value, ranges.current.to, ranges.previous.to),
        ])
      : [ok(NO_BALANCE), ok(NO_BALANCE), ok(this.deps.cashPosition === null ? null : NO_BALANCE)];
    if (!receivables.ok) return receivables;
    if (!payables.ok) return payables;
    if (!cash.ok) return cash;
    const cards = assembleKpiCards({
      current: totals.value.current,
      previous: totals.value.previous,
      series: totals.value.series,
      organizationLevel,
      receivables: receivables.value,
      payables: payables.value,
      cash: cash.value,
    });
    return ok({
      period: parsed.value.period,
      branchId: parsed.value.branchId ?? null,
      currency: totals.value.currency,
      current: ranges.current,
      previous: ranges.previous,
      cards: cards.map((card) => toKpiCardDto(card, totals.value.currency)),
      generatedAt: ctx.clock.now().toISOString(),
    });
  }

  private async balance(
    organizationId: OrganizationId,
    kind: AgingKind,
    current: LocalDate,
    previous: LocalDate,
  ): AsyncResult<BalancePair> {
    const currency = this.deps.calendar.currency;
    const [now, before] = await Promise.all([
      this.deps.dashboard.latestAging(organizationId, kind, current, currency),
      this.deps.dashboard.latestAging(organizationId, kind, previous, currency),
    ]);
    if (!now.ok) return now;
    if (!before.ok) return before;
    return ok({ current: now.value?.total ?? null, previous: before.value?.total ?? null });
  }

  private async cash(
    organizationId: OrganizationId,
    current: LocalDate,
    previous: LocalDate,
  ): AsyncResult<BalancePair | null> {
    const source = this.deps.cashPosition;
    if (source === null) return ok(null);
    const [now, before] = await Promise.all([
      source.cashAndBankBalance(organizationId, current),
      source.cashAndBankBalance(organizationId, previous),
    ]);
    if (!now.ok) return now;
    if (!before.ok) return before;
    return ok({ current: now.value?.amount ?? null, previous: before.value?.amount ?? null });
  }
}

const NO_BALANCE: BalancePair = { current: null, previous: null };
