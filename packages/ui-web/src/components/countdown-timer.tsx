'use client';

import { forwardRef, useEffect, type HTMLAttributes } from 'react';
import { systemClock, type Clock } from '@pravah/kernel';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { usePrefersReducedMotion } from '../lib/use-media-query';
import { useTicker } from '../lib/use-ticker';

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalMs: number;
  expired: boolean;
}

/** Pure countdown arithmetic, clamped at zero. */
export function getCountdownParts(target: Date | number | string, now: number): CountdownParts {
  const targetMs = typeof target === 'number' ? target : new Date(target).getTime();
  const totalMs = Math.max(0, targetMs - now);
  const totalSeconds = Math.floor(totalMs / 1000);
  return {
    days: Math.floor(totalSeconds / 86_400),
    hours: Math.floor((totalSeconds % 86_400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    totalMs,
    expired: totalMs === 0,
  };
}

export interface CountdownTimerLabels {
  days: string;
  hours: string;
  minutes: string;
  seconds: string;
  expired: string;
  /** Accessible summary; receives the parts. */
  remaining: (parts: CountdownParts) => string;
}

const DEFAULT_LABELS: CountdownTimerLabels = {
  days: 'Days',
  hours: 'Hours',
  minutes: 'Minutes',
  seconds: 'Seconds',
  expired: 'Expired',
  remaining: (parts) =>
    parts.expired
      ? 'Expired'
      : `${parts.days} days, ${parts.hours} hours, ${parts.minutes} minutes and ${parts.seconds} seconds remaining`,
};

export interface CountdownTimerProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** The moment the countdown reaches zero. */
  target: Date | number | string;
  /** `boxes` for hero moments, `compact` for "2d 4h 05m" inline, `clock` for 04:05:09. */
  variant?: 'boxes' | 'compact' | 'clock' | undefined;
  labels?: Partial<CountdownTimerLabels> | undefined;
  onExpire?: (() => void) | undefined;
  /** Hide days when zero (compact/clock). */
  hideZeroDays?: boolean | undefined;
  clock?: Clock | undefined;
}

const pad = (value: number) => value.toString().padStart(2, '0');

/**
 * Ticks once a second (every 10s when the viewer prefers reduced motion, so nothing flickers).
 * Announces the remaining time politely, never every second.
 */
export const CountdownTimer = forwardRef<HTMLDivElement, CountdownTimerProps>(
  (
    {
      target,
      variant = 'boxes',
      labels: labelOverrides,
      onExpire,
      hideZeroDays = true,
      clock = systemClock,
      className,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const reducedMotion = usePrefersReducedMotion();
    const now = useTicker(reducedMotion ? 10_000 : 1000, clock);
    const parts = now === null ? null : getCountdownParts(target, now);
    const expired = parts?.expired ?? false;

    useEffect(() => {
      if (expired) onExpire?.();
    }, [expired, onExpire]);

    const summary = parts ? labels.remaining(parts) : '';
    const units = [
      { key: 'days', value: parts?.days ?? 0, label: labels.days },
      { key: 'hours', value: parts?.hours ?? 0, label: labels.hours },
      { key: 'minutes', value: parts?.minutes ?? 0, label: labels.minutes },
      { key: 'seconds', value: parts?.seconds ?? 0, label: labels.seconds },
    ].filter(
      (unit) =>
        !(hideZeroDays && unit.key === 'days' && (parts?.days ?? 0) === 0 && variant !== 'boxes'),
    );

    return (
      <div
        ref={ref}
        role="timer"
        aria-live="polite"
        aria-atomic="true"
        aria-label={summary}
        data-expired={expired ? '' : undefined}
        className={cn('inline-flex items-center gap-2 tabular-nums', className)}
        {...props}
      >
        {expired ? (
          <span className="text-muted-foreground text-sm font-medium">{labels.expired}</span>
        ) : variant === 'boxes' ? (
          units.map((unit) => (
            <span
              key={unit.key}
              className="border-border bg-card flex min-w-14 flex-col items-center rounded-lg border px-2 py-1.5 shadow-xs"
              aria-hidden="true"
            >
              <span className="font-display text-2xl leading-none font-bold text-foreground">
                {parts ? pad(unit.value) : '--'}
              </span>
              <span className="text-2xs text-muted-foreground mt-1 font-medium tracking-wide uppercase">
                {unit.label}
              </span>
            </span>
          ))
        ) : variant === 'clock' ? (
          <span className="font-mono text-base font-semibold text-foreground" aria-hidden="true">
            {parts ? units.map((unit) => pad(unit.value)).join(':') : '--:--:--'}
          </span>
        ) : (
          <span className="text-sm font-medium text-foreground" aria-hidden="true">
            {parts
              ? units
                  .map(
                    (unit) => `${unit.key === 'days' ? unit.value : pad(unit.value)}${unit.key[0]}`,
                  )
                  .join(' ')
              : '--'}
          </span>
        )}
      </div>
    );
  },
);
CountdownTimer.displayName = 'CountdownTimer';
