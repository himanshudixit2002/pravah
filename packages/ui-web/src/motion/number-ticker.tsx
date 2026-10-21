'use client';

import { forwardRef, type HTMLAttributes } from 'react';
import { m, useReducedMotion } from 'motion/react';
import { cn } from '../lib/cn';
import { springs } from './presets';

export interface NumberTickerProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  value: number;
  /** Minimum digit count; pads with leading zeros (odometer style). */
  minDigits?: number | undefined;
  /** Digit grouping separator inserted every three digits. */
  separator?: string | undefined;
  prefix?: string | undefined;
  suffix?: string | undefined;
}

const DIGITS = Array.from({ length: 10 }, (_, index) => index);

function DigitColumn({ digit, reduced }: { digit: number; reduced: boolean }) {
  return (
    <span className="relative inline-block h-[1em] w-[0.62em] overflow-hidden" aria-hidden="true">
      <m.span
        className="absolute inset-x-0 top-0 flex flex-col items-center"
        initial={false}
        animate={{ y: `-${digit}em` }}
        transition={reduced ? { duration: 0 } : springs.snappy}
      >
        {DIGITS.map((item) => (
          <span key={item} className="flex h-[1em] items-center justify-center leading-none">
            {item}
          </span>
        ))}
      </m.span>
    </span>
  );
}

/** Odometer: each digit rolls on its own column (transform only). */
export const NumberTicker = forwardRef<HTMLSpanElement, NumberTickerProps>(
  (
    { value, minDigits = 1, separator = ',', prefix = '', suffix = '', className, ...props },
    ref,
  ) => {
    const reduced = useReducedMotion() ?? false;
    const negative = value < 0;
    const digits = Math.abs(Math.round(value)).toString().padStart(minDigits, '0');
    const chars: { key: string; digit: number | null }[] = [];
    digits.split('').forEach((char, index) => {
      const fromEnd = digits.length - index;
      if (index > 0 && fromEnd % 3 === 0 && separator)
        chars.push({ key: `sep-${index}`, digit: null });
      chars.push({ key: `d-${index}`, digit: Number(char) });
    });
    return (
      <span
        ref={ref}
        className={cn('inline-flex items-center leading-none tabular-nums', className)}
        {...props}
      >
        <span className="sr-only">
          {prefix}
          {negative ? '-' : ''}
          {digits}
          {suffix}
        </span>
        <span aria-hidden="true" className="inline-flex items-center">
          {prefix}
          {negative ? '-' : ''}
          {chars.map((item) =>
            item.digit === null ? (
              <span key={item.key}>{separator}</span>
            ) : (
              <DigitColumn key={item.key} digit={item.digit} reduced={reduced} />
            ),
          )}
          {suffix}
        </span>
      </span>
    );
  },
);
NumberTicker.displayName = 'NumberTicker';
