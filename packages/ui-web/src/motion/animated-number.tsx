'use client';

import { forwardRef, useEffect, useState, type HTMLAttributes } from 'react';
import { animate, m, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { cn } from '../lib/cn';
import { formatNumber } from '../lib/number-format';
import { transitions } from './presets';

export interface AnimatedNumberProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  value: number;
  /** Formats the displayed (interpolated) number; defaults to Indian grouping. */
  format?: ((value: number) => string) | undefined;
  /** Seconds. */
  duration?: number | undefined;
  /** Animate from this value on mount instead of from the current value. */
  from?: number | undefined;
  prefix?: string | undefined;
  suffix?: string | undefined;
}

const defaultFormat = (value: number) => formatNumber(Math.round(value));

/**
 * Counts up to `value` on mount and on every change. Screen readers get the final value through a
 * polite live region; reduced motion snaps immediately.
 */
export const AnimatedNumber = forwardRef<HTMLSpanElement, AnimatedNumberProps>(
  (
    {
      value,
      format = defaultFormat,
      duration = 1,
      from,
      prefix = '',
      suffix = '',
      className,
      ...props
    },
    ref,
  ) => {
    const reduced = useReducedMotion();
    const [initial] = useState(() => from ?? value);
    const motionValue = useMotionValue(initial);
    const text = useTransform(motionValue, (latest) => `${prefix}${format(latest)}${suffix}`);

    useEffect(() => {
      if (reduced) {
        motionValue.set(value);
        return undefined;
      }
      const controls = animate(motionValue, value, { duration, ease: transitions.slower.ease });
      return () => controls.stop();
    }, [value, duration, reduced, motionValue]);

    return (
      <span ref={ref} className={cn('inline-flex tabular-nums', className)} {...props}>
        <m.span aria-hidden="true">{text}</m.span>
        <span className="sr-only" aria-live="polite">
          {prefix}
          {format(value)}
          {suffix}
        </span>
      </span>
    );
  },
);
AnimatedNumber.displayName = 'AnimatedNumber';
