import { divideRounded } from '@pravah/kernel';
import { addDays, type LocalDate } from './local-date';

export const INSIGHT_KINDS = ['sales_drop', 'stock_out', 'unusual_refund_rate'] as const;
export type InsightKind = (typeof INSIGHT_KINDS)[number];

export const INSIGHT_SEVERITIES = ['info', 'warning', 'critical'] as const;
export type InsightSeverity = (typeof INSIGHT_SEVERITIES)[number];

/** An anomaly alert. Metric values are strings so minor units and basis points stay exact. */
export interface Insight {
  readonly kind: InsightKind;
  readonly severity: InsightSeverity;
  readonly day: LocalDate;
  readonly metrics: Readonly<Record<string, string>>;
}

export interface InsightThresholds {
  /** Alert when a day's net sales fall more than this below the same-weekday average (bp). */
  readonly salesDropBasisPoints: bigint;
  /** A drop at least this deep is critical (bp). */
  readonly salesDropCriticalBasisPoints: bigint;
  /** How many previous same weekdays form the baseline. */
  readonly baselineWeeks: number;
  /** New businesses are noisy: the rule waits for this many baseline days with sales. */
  readonly minBaselineDaysWithSales: number;
  /** A refund rate above this over the window is unusual by itself (bp). */
  readonly refundRateBasisPoints: bigint;
  readonly refundWindowDays: number;
  /** Below this much collected in the window (minor units) refund rates are noise. */
  readonly minWindowCollected: bigint;
  readonly refundBaselineDays: number;
  /** The window rate must also reach this multiple of the baseline rate, when there is one. */
  readonly refundBaselineMultiplier: bigint;
  /** This many stock-outs or more is critical. */
  readonly stockOutCriticalCount: number;
}

export const DEFAULT_INSIGHT_THRESHOLDS: InsightThresholds = {
  salesDropBasisPoints: 3_000n,
  salesDropCriticalBasisPoints: 6_000n,
  baselineWeeks: 4,
  minBaselineDaysWithSales: 2,
  refundRateBasisPoints: 1_000n,
  refundWindowDays: 7,
  minWindowCollected: 100_000n,
  refundBaselineDays: 90,
  refundBaselineMultiplier: 2n,
  stockOutCriticalCount: 5,
};

/** What the rules read for one day (organization or branch scope). */
export interface DailyFigures {
  readonly netSales: bigint;
  readonly collected: bigint;
  readonly refunds: bigint;
}

export type FiguresLookup = (day: LocalDate) => DailyFigures;

/**
 * Sales drop: the day's net sales are more than 30% below the average of the same weekday over
 * the previous four weeks. Compared as integers (`(Σ − n·today)·10000 > Σ·threshold`), so the
 * 30% boundary itself does not alert.
 */
export function detectSalesDrop(
  figures: FiguresLookup,
  day: LocalDate,
  thresholds: InsightThresholds = DEFAULT_INSIGHT_THRESHOLDS,
): Insight | null {
  const samples = Array.from(
    { length: thresholds.baselineWeeks },
    (_, i) => figures(addDays(day, -7 * (i + 1))).netSales,
  );
  if (samples.filter((s) => s > 0n).length < thresholds.minBaselineDaysWithSales) return null;
  const sum = samples.reduce((a, b) => a + b, 0n);
  const weeks = BigInt(thresholds.baselineWeeks);
  const today = figures(day).netSales;
  const shortfall = sum - today * weeks;
  if (sum <= 0n || shortfall * 10_000n <= sum * thresholds.salesDropBasisPoints) return null;
  const drop = divideRounded(shortfall * 10_000n, sum, 'HALF_UP');
  return {
    kind: 'sales_drop',
    severity: drop >= thresholds.salesDropCriticalBasisPoints ? 'critical' : 'warning',
    day,
    metrics: {
      netSales: today.toString(),
      baselineAverage: divideRounded(sum, weeks, 'HALF_UP').toString(),
      dropBasisPoints: drop.toString(),
    },
  };
}

function sumWindow(figures: FiguresLookup, last: LocalDate, days: number): DailyFigures {
  let netSales = 0n;
  let collected = 0n;
  let refunds = 0n;
  for (let i = 0; i < days; i += 1) {
    const f = figures(addDays(last, -i));
    netSales += f.netSales;
    collected += f.collected;
    refunds += f.refunds;
  }
  return { netSales, collected, refunds };
}

/**
 * Unusual refund rate: refunds over the last 7 days exceed 10% of collections, and also at least
 * twice the rate of the 90 days before (when those had collections). Small volumes are ignored.
 */
export function detectUnusualRefundRate(
  figures: FiguresLookup,
  day: LocalDate,
  thresholds: InsightThresholds = DEFAULT_INSIGHT_THRESHOLDS,
): Insight | null {
  const window = sumWindow(figures, day, thresholds.refundWindowDays);
  if (window.collected < thresholds.minWindowCollected || window.collected <= 0n) return null;
  // Compared as integers (refunds·10000 vs collected·threshold) so rounding never decides.
  const scaledRefunds = window.refunds * 10_000n;
  if (scaledRefunds <= window.collected * thresholds.refundRateBasisPoints) return null;
  const baseline = sumWindow(
    figures,
    addDays(day, -thresholds.refundWindowDays),
    thresholds.refundBaselineDays,
  );
  if (
    baseline.collected > 0n &&
    window.refunds * baseline.collected <
      thresholds.refundBaselineMultiplier * baseline.refunds * window.collected
  ) {
    return null;
  }
  const rate = divideRounded(scaledRefunds, window.collected, 'HALF_UP');
  const baselineRate =
    baseline.collected > 0n
      ? divideRounded(baseline.refunds * 10_000n, baseline.collected, 'HALF_UP')
      : null;
  const critical = scaledRefunds >= window.collected * thresholds.refundRateBasisPoints * 2n;
  return {
    kind: 'unusual_refund_rate',
    severity: critical ? 'critical' : 'warning',
    day,
    metrics: {
      refunds: window.refunds.toString(),
      collected: window.collected.toString(),
      rateBasisPoints: rate.toString(),
      baselineRateBasisPoints: baselineRate === null ? '' : baselineRate.toString(),
    },
  };
}

export interface StockLevelHint {
  readonly productId: string;
  readonly variantId: string | null;
  readonly locationId: string;
  readonly estimatedOnHandScaled: bigint;
}

/** Stock-outs: low-stock items whose estimated quantity reached zero. One alert for all of them. */
export function detectStockOuts(
  items: readonly StockLevelHint[],
  day: LocalDate,
  thresholds: InsightThresholds = DEFAULT_INSIGHT_THRESHOLDS,
): Insight | null {
  const out = items.filter((item) => item.estimatedOnHandScaled <= 0n);
  if (out.length === 0) return null;
  return {
    kind: 'stock_out',
    severity: out.length >= thresholds.stockOutCriticalCount ? 'critical' : 'warning',
    day,
    metrics: {
      count: String(out.length),
      productIds: out
        .slice(0, 5)
        .map((item) => item.productId)
        .join(','),
    },
  };
}
