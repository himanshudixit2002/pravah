'use client';

import { useId, type ReactNode } from 'react';
import {
  Area,
  AreaChart as RechartsAreaChart,
  Bar,
  BarChart as RechartsBarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { formatCompactIndian, formatNumber } from '../lib/number-format';
import { usePrefersReducedMotion } from '../lib/use-media-query';
import { Skeleton } from './skeleton';

/** Token-backed series colors. */
export const CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
] as const;

export type ChartDatum = Record<string, string | number | null | undefined>;

export interface ChartSeries {
  /** Key in each datum. */
  key: string;
  label: string;
  /** Overrides the palette color (any CSS color, prefer tokens). */
  color?: string | undefined;
}

export interface ChartLabels {
  /** Accessible table caption. */
  caption: string;
  category: string;
}

const DEFAULT_CHART_LABELS: ChartLabels = { caption: 'Chart data', category: 'Category' };

interface ChartBaseProps {
  data: readonly ChartDatum[];
  /** Key used for the category axis / slice names. */
  xKey: string;
  series: readonly ChartSeries[];
  height?: number | undefined;
  className?: string | undefined;
  /** Formats values in tooltips, axes and the accessible table. */
  formatValue?: ((value: number, seriesKey: string) => string) | undefined;
  formatCategory?: ((value: string | number) => string) | undefined;
  loading?: boolean | undefined;
  labels?: Partial<ChartLabels> | undefined;
  /** Hide the visible axes/grid for a minimal look. */
  minimal?: boolean | undefined;
}

const defaultFormatValue = (value: number) => formatNumber(value);

function ChartFrame({
  height,
  className,
  loading,
  children,
  table,
}: {
  height: number;
  className: string | undefined;
  loading: boolean | undefined;
  children: ReactNode;
  table: ReactNode;
}) {
  return (
    <div
      className={cn('text-muted-foreground relative w-full text-xs', className)}
      style={{ height }}
    >
      {loading ? (
        <Skeleton className="size-full" />
      ) : (
        <>
          <div className="size-full" aria-hidden="true">
            {children}
          </div>
          {table}
        </>
      )}
    </div>
  );
}

/** Visually hidden data table so screen readers get the numbers, not a picture. */
function AccessibleTable({
  data,
  xKey,
  series,
  formatValue,
  formatCategory,
  labels,
  id,
}: ChartBaseProps & { labels: ChartLabels; id: string }) {
  const fmt = formatValue ?? defaultFormatValue;
  return (
    <table id={id} className="sr-only">
      <caption>{labels.caption}</caption>
      <thead>
        <tr>
          <th scope="col">{labels.category}</th>
          {series.map((s) => (
            <th key={s.key} scope="col">
              {s.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {data.map((row, index) => {
          const category = row[xKey];
          return (
            <tr key={index}>
              <th scope="row">
                {category === null || category === undefined
                  ? ''
                  : (formatCategory?.(category) ?? String(category))}
              </th>
              {series.map((s) => {
                const value = row[s.key];
                return <td key={s.key}>{typeof value === 'number' ? fmt(value, s.key) : ''}</td>;
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ChartTooltip({
  active,
  payload,
  label,
  formatValue,
  formatCategory,
  seriesLabels,
}: TooltipContentProps & {
  formatValue: (value: number, key: string) => string;
  formatCategory: ((value: string | number) => string) | undefined;
  seriesLabels: Record<string, string>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="border-border bg-popover text-popover-foreground min-w-32 rounded-lg border p-3 text-xs shadow-lg">
      {label !== undefined ? (
        <p className="mb-2 font-medium">{formatCategory ? formatCategory(label) : String(label)}</p>
      ) : null}
      <ul className="space-y-1">
        {payload.map((entry) => {
          const key = String(entry.dataKey ?? entry.name ?? '');
          const value = typeof entry.value === 'number' ? entry.value : Number(entry.value ?? 0);
          return (
            <li key={key} className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground inline-flex items-center gap-1.5">
                <span
                  className="size-2 rounded-full"
                  style={{ background: entry.color ?? entry.fill ?? CHART_COLORS[0] }}
                  aria-hidden="true"
                />
                {seriesLabels[key] ?? key}
              </span>
              <span className="font-medium tabular-nums">{formatValue(value, key)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function useChartCommon(props: ChartBaseProps) {
  const labels = mergeLabels(DEFAULT_CHART_LABELS, props.labels);
  const tableId = useId();
  const reduced = usePrefersReducedMotion();
  const fmt = props.formatValue ?? defaultFormatValue;
  const seriesLabels = Object.fromEntries(props.series.map((s) => [s.key, s.label]));
  const colorOf = (index: number, series: ChartSeries) =>
    series.color ?? CHART_COLORS[index % CHART_COLORS.length] ?? CHART_COLORS[0];
  return { labels, tableId, reduced, fmt, seriesLabels, colorOf };
}

export interface AreaChartProps extends ChartBaseProps {
  stacked?: boolean | undefined;
  curve?: 'monotone' | 'linear' | 'step' | undefined;
}

export function AreaChart(props: AreaChartProps) {
  const {
    data,
    xKey,
    series,
    height = 240,
    className,
    formatCategory,
    loading,
    minimal,
    stacked,
    curve = 'monotone',
  } = props;
  const { labels, tableId, reduced, fmt, seriesLabels, colorOf } = useChartCommon(props);
  const gradientId = useId();
  return (
    <ChartFrame
      height={height}
      className={className}
      loading={loading}
      table={<AccessibleTable {...props} labels={labels} id={tableId} />}
    >
      <ResponsiveContainer width="100%" height="100%">
        <RechartsAreaChart
          data={[...data]}
          margin={{ top: 8, right: 8, left: minimal ? 0 : -16, bottom: 0 }}
        >
          <defs>
            {series.map((s, index) => (
              <linearGradient key={s.key} id={`${gradientId}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={colorOf(index, s)} stopOpacity={0.35} />
                <stop offset="100%" stopColor={colorOf(index, s)} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          {minimal ? null : (
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
          )}
          <XAxis
            dataKey={xKey}
            hide={minimal ?? false}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={24}
            tickFormatter={(value: string | number) =>
              formatCategory ? formatCategory(value) : String(value)
            }
          />
          <YAxis
            hide={minimal ?? false}
            tickLine={false}
            axisLine={false}
            width={48}
            tickFormatter={(value: number) => formatCompactIndian(value)}
          />
          <Tooltip
            cursor={{ stroke: 'var(--border)' }}
            content={(tooltipProps) => (
              <ChartTooltip
                {...tooltipProps}
                formatValue={fmt}
                formatCategory={formatCategory}
                seriesLabels={seriesLabels}
              />
            )}
          />
          {series.map((s, index) => (
            <Area
              key={s.key}
              type={curve}
              dataKey={s.key}
              name={s.label}
              {...(stacked ? { stackId: 'stack' } : {})}
              stroke={colorOf(index, s)}
              strokeWidth={2}
              fill={`url(#${gradientId}-${s.key})`}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
              isAnimationActive={!reduced}
            />
          ))}
        </RechartsAreaChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export interface BarChartProps extends ChartBaseProps {
  stacked?: boolean | undefined;
  layout?: 'vertical' | 'horizontal' | undefined;
}

export function BarChart(props: BarChartProps) {
  const {
    data,
    xKey,
    series,
    height = 240,
    className,
    formatCategory,
    loading,
    minimal,
    stacked,
    layout = 'horizontal',
  } = props;
  const { labels, tableId, reduced, fmt, seriesLabels, colorOf } = useChartCommon(props);
  const vertical = layout === 'vertical';
  return (
    <ChartFrame
      height={height}
      className={className}
      loading={loading}
      table={<AccessibleTable {...props} labels={labels} id={tableId} />}
    >
      <ResponsiveContainer width="100%" height="100%">
        <RechartsBarChart
          data={[...data]}
          layout={vertical ? 'vertical' : 'horizontal'}
          margin={{ top: 8, right: 8, left: minimal ? 0 : -16, bottom: 0 }}
          barCategoryGap="20%"
        >
          {minimal ? null : (
            <CartesianGrid
              vertical={vertical}
              horizontal={!vertical}
              stroke="var(--border)"
              strokeDasharray="3 3"
            />
          )}
          {vertical ? (
            <>
              <XAxis
                type="number"
                hide={minimal ?? false}
                tickLine={false}
                axisLine={false}
                tickFormatter={(value: number) => formatCompactIndian(value)}
              />
              <YAxis
                type="category"
                dataKey={xKey}
                hide={minimal ?? false}
                tickLine={false}
                axisLine={false}
                width={96}
                tickFormatter={(value: string | number) =>
                  formatCategory ? formatCategory(value) : String(value)
                }
              />
            </>
          ) : (
            <>
              <XAxis
                dataKey={xKey}
                hide={minimal ?? false}
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                tickFormatter={(value: string | number) =>
                  formatCategory ? formatCategory(value) : String(value)
                }
              />
              <YAxis
                hide={minimal ?? false}
                tickLine={false}
                axisLine={false}
                width={48}
                tickFormatter={(value: number) => formatCompactIndian(value)}
              />
            </>
          )}
          <Tooltip
            cursor={{ fill: 'var(--muted)', opacity: 0.6 }}
            content={(tooltipProps) => (
              <ChartTooltip
                {...tooltipProps}
                formatValue={fmt}
                formatCategory={formatCategory}
                seriesLabels={seriesLabels}
              />
            )}
          />
          {series.map((s, index) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              {...(stacked ? { stackId: 'stack' } : {})}
              fill={colorOf(index, s)}
              radius={stacked ? 0 : vertical ? [0, 6, 6, 0] : [6, 6, 0, 0]}
              maxBarSize={48}
              isAnimationActive={!reduced}
            />
          ))}
        </RechartsBarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export interface DonutChartProps extends Omit<ChartBaseProps, 'series' | 'xKey'> {
  /** Key holding the slice name. */
  nameKey: string;
  /** Key holding the slice value. */
  valueKey: string;
  /** Text in the middle, e.g. the total. */
  centerLabel?: ReactNode;
  centerValue?: ReactNode;
  colors?: readonly string[] | undefined;
}

export function DonutChart(props: DonutChartProps) {
  const {
    data,
    nameKey,
    valueKey,
    height = 240,
    className,
    loading,
    centerLabel,
    centerValue,
    colors = CHART_COLORS,
    formatValue,
    formatCategory,
    labels: labelOverrides,
  } = props;
  const labels = mergeLabels(DEFAULT_CHART_LABELS, labelOverrides);
  const tableId = useId();
  const reduced = usePrefersReducedMotion();
  const fmt = formatValue ?? defaultFormatValue;
  const seriesLabels = Object.fromEntries(
    data.map((row) => [String(row[nameKey]), String(row[nameKey])]),
  );
  return (
    <ChartFrame
      height={height}
      className={className}
      loading={loading}
      table={
        <AccessibleTable
          data={data}
          xKey={nameKey}
          series={[{ key: valueKey, label: labels.caption }]}
          formatValue={formatValue}
          formatCategory={formatCategory}
          labels={labels}
          id={tableId}
        />
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Tooltip
            content={(tooltipProps) => (
              <ChartTooltip
                {...tooltipProps}
                formatValue={fmt}
                formatCategory={formatCategory}
                seriesLabels={seriesLabels}
              />
            )}
          />
          <Pie
            data={[...data]}
            dataKey={valueKey}
            nameKey={nameKey}
            innerRadius="68%"
            outerRadius="92%"
            paddingAngle={2}
            cornerRadius={6}
            stroke="var(--card)"
            strokeWidth={2}
            isAnimationActive={!reduced}
          >
            {data.map((_, index) => (
              <Cell key={index} fill={colors[index % colors.length] ?? CHART_COLORS[0]} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      {centerLabel || centerValue ? (
        <div
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"
          aria-hidden="true"
        >
          {centerValue ? (
            <span className="font-display text-2xl font-bold text-foreground tabular-nums">
              {centerValue}
            </span>
          ) : null}
          {centerLabel ? (
            <span className="text-muted-foreground text-xs">{centerLabel}</span>
          ) : null}
        </div>
      ) : null}
    </ChartFrame>
  );
}

export interface SparklineProps {
  data: readonly number[];
  color?: string | undefined;
  height?: number | undefined;
  className?: string | undefined;
  /** Accessible description, e.g. "Revenue over the last 30 days". */
  label: string;
  showArea?: boolean | undefined;
}

/** Tiny trend line for stat cards; no axes, one color, accessible via `label`. */
export function Sparkline({
  data,
  color = CHART_COLORS[0],
  height = 48,
  className,
  label,
  showArea = true,
}: SparklineProps) {
  const reduced = usePrefersReducedMotion();
  const gradientId = useId();
  const rows = data.map((value, index) => ({ index, value }));
  const trend = data.length > 1 ? (data[data.length - 1] ?? 0) - (data[0] ?? 0) : 0;
  return (
    <div
      role="img"
      aria-label={`${label}: ${trend >= 0 ? '+' : ''}${formatNumber(trend)}`}
      className={cn('w-full', className)}
      style={{ height }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <RechartsAreaChart data={rows} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={showArea ? 0.3 : 0} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            dot={false}
            activeDot={false}
            isAnimationActive={!reduced}
          />
        </RechartsAreaChart>
      </ResponsiveContainer>
    </div>
  );
}
