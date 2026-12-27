'use client';

import { AreaChart, BarChart, DonutChart } from '@pravah/ui-web/components/charts';
import { useLocale } from 'next-intl';
import { formatMinor } from '@/features/accounting/shared/money';

/**
 * One chart of a finance report. Values arrive as minor-unit strings and are plotted in rupees
 * (whole units) only here; tooltips and the accessible table format them back through
 * `Money.format()`. Loaded lazily (`LazyReportChart`): recharts never blocks the table.
 */
export interface ReportChartProps {
  readonly kind: 'bar' | 'area' | 'donut';
  readonly caption: string;
  readonly categoryLabel: string;
  readonly currency: string;
  readonly data: readonly Readonly<Record<string, string>>[];
  /** Category key in each datum. */
  readonly xKey: string;
  readonly series: readonly { readonly key: string; readonly label: string }[];
  readonly height?: number;
}

function toUnits(minor: string): number {
  // Charts need numbers; dividing in bigint first keeps every paisa-exact total exact to the rupee.
  return Number(BigInt(minor) / 100n);
}

export default function ReportChart({
  kind,
  caption,
  categoryLabel,
  currency,
  data,
  xKey,
  series,
  height = 260,
}: ReportChartProps) {
  const locale = useLocale();
  const plotted = data.map((datum) => ({
    ...datum,
    ...Object.fromEntries(series.map((entry) => [entry.key, toUnits(datum[entry.key] ?? '0')])),
  }));
  const formatValue = (value: number) =>
    formatMinor(String(Math.round(value) * 100), currency, locale);
  const labels = { caption, category: categoryLabel };
  if (kind === 'donut') {
    const [first] = series;
    return (
      <DonutChart
        data={plotted}
        nameKey={xKey}
        valueKey={first?.key ?? 'value'}
        height={height}
        formatValue={formatValue}
        labels={labels}
      />
    );
  }
  const Chart = kind === 'area' ? AreaChart : BarChart;
  return (
    <Chart
      data={plotted}
      xKey={xKey}
      series={series.map((entry) => ({ key: entry.key, label: entry.label }))}
      height={height}
      formatValue={formatValue}
      labels={labels}
    />
  );
}
