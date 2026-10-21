'use client';

import { forwardRef, useId, useState, type HTMLAttributes } from 'react';
import { Star } from 'lucide-react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';

export interface RatingLabels {
  /** Accessible group name. */
  rating: string;
  star: (value: number, max: number) => string;
  current: (value: number, max: number) => string;
}

const DEFAULT_LABELS: RatingLabels = {
  rating: 'Rating',
  star: (value, max) => `${value} of ${max} stars`,
  current: (value, max) => `Rated ${value} out of ${max}`,
};

export interface RatingProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onChange'> {
  value: number;
  max?: number | undefined;
  /** When set, the rating becomes an input (radio group with arrow-key support). */
  onChange?: ((value: number) => void) | undefined;
  size?: 'sm' | 'md' | 'lg' | undefined;
  disabled?: boolean | undefined;
  /** Shows "4.3" next to the stars in read-only mode. */
  showValue?: boolean | undefined;
  count?: number | undefined;
  labels?: Partial<RatingLabels> | undefined;
  name?: string | undefined;
}

const SIZE_CLASSES = { sm: 'size-4', md: 'size-5', lg: 'size-7' } as const;

/** Stars with partial fill for read-only averages; input mode is a native radio group (arrow keys move). */
export const Rating = forwardRef<HTMLDivElement, RatingProps>(
  (
    {
      value,
      max = 5,
      onChange,
      size = 'md',
      disabled,
      showValue,
      count,
      labels: labelOverrides,
      name,
      className,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const groupId = useId();
    const [hovered, setHovered] = useState<number | null>(null);
    const interactive = Boolean(onChange) && !disabled;
    const shown = hovered ?? value;

    const stars = Array.from({ length: max }, (_, index) => {
      const starValue = index + 1;
      const fill = Math.min(1, Math.max(0, shown - index));
      const star = (
        <span className={cn('relative inline-block', SIZE_CLASSES[size])} aria-hidden="true">
          <Star className={cn('absolute inset-0 size-full text-stone-300 dark:text-stone-600')} />
          <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
            <Star
              className={cn(
                'fill-accent text-accent duration-fast ease-standard size-full transition-transform',
                interactive && hovered === starValue && 'scale-110',
              )}
            />
          </span>
        </span>
      );
      if (!interactive) return <span key={starValue}>{star}</span>;
      const checked = Math.round(value) === starValue;
      return (
        <label
          key={starValue}
          className="has-[input:focus-visible]:ring-ring cursor-pointer rounded-sm p-0.5 has-[input:focus-visible]:ring-2"
          onMouseEnter={() => setHovered(starValue)}
          onMouseLeave={() => setHovered(null)}
        >
          <input
            type="radio"
            name={name ?? groupId}
            value={starValue}
            checked={checked}
            disabled={disabled}
            onChange={() => onChange?.(starValue)}
            className="sr-only"
            aria-label={labels.star(starValue, max)}
          />
          {star}
        </label>
      );
    });

    const trailing = (
      <>
        {showValue ? (
          <span className="ml-1 text-sm font-medium text-foreground tabular-nums">
            {value.toFixed(1)}
          </span>
        ) : null}
        {count !== undefined ? (
          <span className="text-muted-foreground text-xs">({count})</span>
        ) : null}
      </>
    );
    const classes = cn('inline-flex items-center gap-1', disabled && 'opacity-60', className);
    if (!interactive) {
      return (
        <div
          ref={ref}
          role="img"
          aria-label={labels.current(value, max)}
          className={classes}
          {...props}
        >
          <span className="inline-flex items-center gap-0.5">{stars}</span>
          {trailing}
        </div>
      );
    }
    return (
      <div ref={ref} role="radiogroup" aria-label={labels.rating} className={classes} {...props}>
        <span className="inline-flex items-center gap-0.5">{stars}</span>
        {trailing}
      </div>
    );
  },
);
Rating.displayName = 'Rating';
