'use client';

import { forwardRef, type ComponentPropsWithoutRef, type ComponentRef } from 'react';
import { Progress as ProgressPrimitive } from 'radix-ui';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';

const progressVariants = cva('bg-muted relative w-full overflow-hidden rounded-full', {
  variants: {
    size: { sm: 'h-1.5', md: 'h-2.5', lg: 'h-4' },
    tone: {
      primary: '[--progress-fill:var(--color-primary)]',
      accent: '[--progress-fill:var(--color-accent)]',
      success: '[--progress-fill:var(--color-success)]',
      warning: '[--progress-fill:var(--color-warning)]',
      destructive: '[--progress-fill:var(--color-destructive)]',
    },
  },
  defaultVariants: { size: 'md', tone: 'primary' },
});

export interface ProgressProps
  extends
    Omit<ComponentPropsWithoutRef<typeof ProgressPrimitive.Root>, 'value'>,
    VariantProps<typeof progressVariants> {
  /** 0..max. Omit for an indeterminate bar. */
  value?: number | null | undefined;
  max?: number | undefined;
  /** Visible label rendered above the bar; also used as the accessible name. */
  label?: string | undefined;
  /** Show the percentage next to the label. */
  showValue?: boolean | undefined;
}

export const Progress = forwardRef<ComponentRef<typeof ProgressPrimitive.Root>, ProgressProps>(
  ({ className, value, max = 100, size, tone, label, showValue, ...props }, ref) => {
    const indeterminate = value === null || value === undefined;
    const percent = indeterminate ? 0 : Math.min(100, Math.max(0, (value / max) * 100));
    return (
      <div className="flex w-full flex-col gap-1.5">
        {label || showValue ? (
          <div className="flex items-center justify-between text-xs">
            {label ? <span className="font-medium text-foreground">{label}</span> : <span />}
            {showValue && !indeterminate ? (
              <span className="text-muted-foreground tabular-nums">{Math.round(percent)}%</span>
            ) : null}
          </div>
        ) : null}
        <ProgressPrimitive.Root
          ref={ref}
          className={cn(progressVariants({ size, tone }), className)}
          value={indeterminate ? null : value}
          max={max}
          aria-label={label ?? props['aria-label']}
          {...props}
        >
          <ProgressPrimitive.Indicator
            className={cn(
              'duration-slow ease-emphasized h-full rounded-full bg-(--progress-fill) transition-transform',
              indeterminate && 'motion-safe:animate-indeterminate w-1/3',
            )}
            style={
              indeterminate
                ? { transform: 'translateX(-100%)' }
                : { transform: `translateX(-${100 - percent}%)` }
            }
          />
        </ProgressPrimitive.Root>
      </div>
    );
  },
);
Progress.displayName = 'Progress';
