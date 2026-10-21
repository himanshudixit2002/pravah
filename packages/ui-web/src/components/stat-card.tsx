'use client';

import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '../lib/cn';
import { AnimatedNumber, type AnimatedNumberProps } from '../motion/animated-number';
import { Card } from './card';
import { Skeleton } from './skeleton';

export interface StatDelta {
  /** Percentage or absolute change; sign decides the arrow. */
  value: number;
  /** Already formatted, e.g. "+12.5%". Falls back to a signed percentage. */
  label?: string | undefined;
  /** Compare period text, e.g. "vs last month". */
  caption?: string | undefined;
  /** When lower is better (refund rate), flip the colors. */
  invert?: boolean | undefined;
}

export interface StatCardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  label: ReactNode;
  /** A number animates with `AnimatedNumber`; any ReactNode (e.g. `<Money />`) renders as-is. */
  value: number | ReactNode;
  format?: AnimatedNumberProps['format'];
  delta?: StatDelta | undefined;
  icon?: ReactNode;
  /** Small chart slot rendered at the bottom (use `Sparkline`). */
  sparkline?: ReactNode;
  loading?: boolean | undefined;
  /** Secondary line under the value. */
  hint?: ReactNode;
  tone?: 'default' | 'primary' | 'accent' | undefined;
}

function DeltaChip({ delta }: { delta: StatDelta }) {
  const direction = delta.value > 0 ? 'up' : delta.value < 0 ? 'down' : 'flat';
  const positive = delta.invert ? direction === 'down' : direction === 'up';
  const negative = delta.invert ? direction === 'up' : direction === 'down';
  const Icon = direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : Minus;
  const text = delta.label ?? `${delta.value > 0 ? '+' : ''}${delta.value.toFixed(1)}%`;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <span
        className={cn(
          'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium tabular-nums',
          positive && 'bg-success/15 text-success',
          negative && 'bg-destructive/15 text-destructive',
          direction === 'flat' && 'bg-muted text-muted-foreground',
        )}
      >
        <Icon className="size-3" aria-hidden="true" />
        {text}
      </span>
      {delta.caption ? <span className="text-muted-foreground">{delta.caption}</span> : null}
    </span>
  );
}

/** KPI tile: label, big animated value, delta chip and an optional sparkline. */
export const StatCard = forwardRef<HTMLDivElement, StatCardProps>(
  (
    {
      label,
      value,
      format,
      delta,
      icon,
      sparkline,
      loading,
      hint,
      tone = 'default',
      className,
      ...props
    },
    ref,
  ) => (
    <Card
      ref={ref}
      padding="md"
      className={cn(
        'relative flex flex-col gap-3 overflow-hidden',
        tone === 'primary' && 'bg-primary text-primary-foreground border-primary',
        tone === 'accent' && 'bg-accent text-accent-foreground border-accent',
        className,
      )}
      aria-busy={loading ? true : undefined}
      {...props}
    >
      <div className="flex items-start justify-between gap-3">
        <p
          className={cn(
            'text-sm font-medium',
            tone === 'default' ? 'text-muted-foreground' : 'opacity-90',
          )}
        >
          {label}
        </p>
        {icon ? (
          <span
            className={cn(
              'flex size-9 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4',
              tone === 'default' ? 'bg-primary/10 text-primary' : 'bg-background/20',
            )}
            aria-hidden="true"
          >
            {icon}
          </span>
        ) : null}
      </div>
      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-4 w-20" />
        </div>
      ) : (
        <div className="space-y-1">
          <div className="font-display text-3xl leading-none font-bold tracking-tight tabular-nums">
            {typeof value === 'number' ? <AnimatedNumber value={value} format={format} /> : value}
          </div>
          {delta ? <DeltaChip delta={delta} /> : null}
          {hint ? (
            <p
              className={cn('text-xs', tone === 'default' ? 'text-muted-foreground' : 'opacity-80')}
            >
              {hint}
            </p>
          ) : null}
        </div>
      )}
      {sparkline ? <div className="-mx-2 -mb-2 h-12">{sparkline}</div> : null}
    </Card>
  ),
);
StatCard.displayName = 'StatCard';

/** Alias: product copy calls them KPIs. */
export const KpiCard = StatCard;
