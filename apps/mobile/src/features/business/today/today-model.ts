import { Currency, Money } from '@pravah/kernel';
import {
  type DashboardKpisDto,
  type KpiCardDto,
  type SalesTrendDto,
  type TasksAndAlertsDto,
} from '@pravah/reporting';
import { type CounterFormat } from '@pravah/ui-native';

/** The KPI cards a phone shows, in this order (the web dashboard shows all of them). */
export const TODAY_KPI_KEYS = ['sales', 'collections', 'invoices', 'receivables'] as const;
export type TodayKpiKey = (typeof TODAY_KPI_KEYS)[number];

export type KpiTile =
  | {
      readonly key: TodayKpiKey;
      readonly status: 'ready';
      /** Whole rupees for money cards (display only: the counter animates a number), else a count. */
      readonly value: number;
      readonly format: CounterFormat;
      /** Change versus yesterday as a fraction (0.12 is +12%); absent for a first day. */
      readonly delta: number | undefined;
    }
  | {
      readonly key: TodayKpiKey;
      readonly status: 'unavailable';
      readonly reason: NonNullable<KpiCardDto['unavailableReason']> | 'no_value';
    };

function wholeMajorUnits(minor: string, currency: string): number {
  const money = Money.fromJSON({ amount: minor, currency }).roundToMajor();
  return Number(money.amount / money.currency.minorUnitFactor);
}

function counterFormat(card: KpiCardDto, currency: string): CounterFormat {
  if (card.unit === 'count') return { fractionDigits: 0 };
  const symbol = Currency.isKnown(currency) ? Currency.get(currency).symbol : '';
  return { prefix: symbol, fractionDigits: 0, grouping: 'indian' };
}

/**
 * Reporting's KPI cards as tiles: money in whole rupees with Indian grouping for the animated
 * counter (exact amounts stay in the reports), the change in basis points as a fraction, and a
 * card reporting cannot fill (branch-scoped views, no snapshot yet) marked as such.
 */
export function kpiTiles(dto: DashboardKpisDto): KpiTile[] {
  return TODAY_KPI_KEYS.map((key): KpiTile => {
    const card = dto.cards.find((entry) => entry.key === key);
    if (card === undefined) return { key, status: 'unavailable', reason: 'no_source' };
    if (card.unavailableReason !== null) {
      return { key, status: 'unavailable', reason: card.unavailableReason };
    }
    if (card.value === null) return { key, status: 'unavailable', reason: 'no_value' };
    const currency = card.currency ?? dto.currency;
    return {
      key,
      status: 'ready',
      value: card.unit === 'money' ? wholeMajorUnits(card.value, currency) : Number(card.value),
      format: counterFormat(card, currency),
      delta:
        card.deltaBasisPoints === null || card.direction === 'new'
          ? undefined
          : Number(card.deltaBasisPoints) / 10_000,
    };
  });
}

export interface TrendSummary {
  /** Net sales per day in paise as numbers, for drawing only. */
  readonly values: readonly number[];
  readonly total: Money;
  /** Last day versus the first, as a fraction; null when the first day had no sales. */
  readonly change: number | null;
}

export function trendSummary(dto: SalesTrendDto): TrendSummary {
  const amounts = dto.points.map((point) => Money.fromJSON(point.netSales));
  const total = Money.sum(amounts, dto.currency);
  const first = amounts[0];
  const last = amounts[amounts.length - 1];
  const change =
    first === undefined || last === undefined || first.isZero()
      ? null
      : Number(((last.amount - first.amount) * 10_000n) / first.amount) / 10_000;
  return { values: amounts.map((amount) => Number(amount.amount)), total, change };
}

export type TaskRoute = '/orders' | '/manage/claims' | '/manage/stock';

export interface TaskRow {
  readonly kind: TasksAndAlertsDto['tasks'][number]['kind'];
  readonly count: number;
  readonly route: TaskRoute;
}

const TASK_ROUTES: Readonly<Record<TaskRow['kind'], TaskRoute>> = {
  orders_to_confirm: '/orders',
  orders_to_fulfil: '/orders',
  claims_to_review: '/manage/claims',
  low_stock: '/manage/stock',
  stock_out: '/manage/stock',
};

/** What needs attention now, most urgent kinds first; nothing to do means no row. */
export function taskRows(dto: TasksAndAlertsDto): TaskRow[] {
  const order: readonly TaskRow['kind'][] = [
    'orders_to_confirm',
    'claims_to_review',
    'stock_out',
    'orders_to_fulfil',
    'low_stock',
  ];
  return order.flatMap((kind) => {
    const count = dto.tasks.find((task) => task.kind === kind)?.count ?? 0;
    return count > 0 ? [{ kind, count, route: TASK_ROUTES[kind] }] : [];
  });
}
