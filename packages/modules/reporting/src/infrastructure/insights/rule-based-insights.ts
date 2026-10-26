import { Money, ok, type AsyncResult } from '@pravah/kernel';
import { type ReportingCalendar } from '../../domain/calendar';
import {
  DEFAULT_INSIGHT_THRESHOLDS,
  detectSalesDrop,
  detectStockOuts,
  detectUnusualRefundRate,
  type DailyFigures,
  type Insight,
  type InsightThresholds,
} from '../../domain/insights';
import { addDays, type LocalDate } from '../../domain/local-date';
import { addMeasures, emptyMeasures, netSales } from '../../domain/measures';
import {
  type DashboardReadModel,
  type InsightAnswer,
  type InsightRequest,
  type InsightsPort,
} from '../../domain/ports';
import { parseQuestion } from '../../domain/questions';
import { estimatedOnHand } from '../../domain/stock';

/** Days of history the rules read: the refund window, its 90-day baseline, and four weeks back. */
function historyDays(t: InsightThresholds): number {
  return Math.max(t.refundWindowDays + t.refundBaselineDays, 7 * t.baselineWeeks) + 1;
}

/** Low-stock rows the stock-out rule looks at. */
const STOCK_RULE_LIMIT = 200;

/**
 * The working `InsightsPort` adapter: threshold rules over the read models and a fixed set of
 * question intents. An LLM adapter can replace it behind the same port.
 */
export class RuleBasedInsights implements InsightsPort {
  constructor(
    private readonly dashboard: DashboardReadModel,
    private readonly calendar: ReportingCalendar,
    private readonly thresholds: InsightThresholds = DEFAULT_INSIGHT_THRESHOLDS,
  ) {}

  async alerts(
    request: InsightRequest & { readonly day: LocalDate },
  ): AsyncResult<readonly Insight[]> {
    const { organizationId, scope, day } = request;
    const [series, stock] = await Promise.all([
      this.dashboard.salesSeries(
        organizationId,
        scope,
        { from: addDays(day, -historyDays(this.thresholds)), to: day },
        'day',
      ),
      this.dashboard.lowStock(organizationId, scope, STOCK_RULE_LIMIT),
    ]);
    if (!series.ok) return series;
    if (!stock.ok) return stock;
    const byDay = new Map<string, DailyFigures>(
      series.value.map((point) => [
        point.start,
        {
          netSales: netSales(point.measures),
          collected: point.measures.collected,
          refunds: point.measures.refunds,
        },
      ]),
    );
    const figures = (d: LocalDate): DailyFigures =>
      byDay.get(d) ?? { netSales: 0n, collected: 0n, refunds: 0n };
    const found = [
      detectSalesDrop(figures, day, this.thresholds),
      detectUnusualRefundRate(figures, day, this.thresholds),
      detectStockOuts(
        stock.value.map((item) => ({
          productId: item.item.productId,
          variantId: item.item.variantId,
          locationId: item.item.locationId,
          estimatedOnHandScaled: estimatedOnHand(item),
        })),
        day,
        this.thresholds,
      ),
    ];
    return ok(found.filter((insight): insight is Insight => insight !== null));
  }

  async ask(
    request: InsightRequest & { readonly today: LocalDate; readonly question: string },
  ): AsyncResult<InsightAnswer> {
    const { organizationId, scope } = request;
    const question = parseQuestion(request.question, request.today);
    const money = (amount: bigint) => Money.of(amount, this.calendar.currency);
    switch (question.intent) {
      case 'top_products': {
        const ranking = await this.dashboard.topProducts(
          organizationId,
          scope,
          question.range,
          question.limit,
        );
        return ranking.ok
          ? ok({ kind: 'products', question, products: ranking.value.items })
          : ranking;
      }
      case 'top_customers': {
        const ranking = await this.dashboard.topCustomers(
          organizationId,
          scope,
          question.range,
          question.limit,
        );
        return ranking.ok
          ? ok({ kind: 'customers', question, customers: ranking.value.items })
          : ranking;
      }
      case 'sales_total':
      case 'collections_total': {
        const series = await this.dashboard.salesSeries(
          organizationId,
          scope,
          question.range,
          'day',
        );
        if (!series.ok) return series;
        const total = series.value.reduce(
          (acc, point) => addMeasures(acc, point.measures),
          emptyMeasures(),
        );
        return question.intent === 'sales_total'
          ? ok({ kind: 'money', question, metric: 'sales', amount: money(netSales(total)) })
          : ok({ kind: 'money', question, metric: 'collections', amount: money(total.collected) });
      }
      case 'low_stock': {
        const items = await this.dashboard.lowStock(organizationId, scope, question.limit);
        return items.ok ? ok({ kind: 'stock', question, items: items.value }) : items;
      }
      case 'receivables': {
        // Receivables are organization-level: a branch view has no answer.
        if (scope.kind !== 'organization') return ok({ kind: 'unsupported', question });
        const snapshot = await this.dashboard.latestAging(
          organizationId,
          'receivable',
          request.today,
          this.calendar.currency,
        );
        if (!snapshot.ok) return snapshot;
        return ok({
          kind: 'money',
          question,
          metric: 'receivables',
          amount: money(snapshot.value?.total ?? 0n),
        });
      }
      case 'unknown':
        return ok({ kind: 'unsupported', question });
    }
  }
}
