'use client';

import { forwardRef, useId, type ChangeEvent, type KeyboardEvent } from 'react';
import { Minus, Plus } from 'lucide-react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { Input, type InputProps } from './input';

export interface NumberInputLabels {
  increment: string;
  decrement: string;
}

const DEFAULT_LABELS: NumberInputLabels = { increment: 'Increase', decrement: 'Decrease' };

export interface NumberInputProps extends Omit<
  InputProps,
  'value' | 'defaultValue' | 'onChange' | 'type' | 'prefix' | 'suffix'
> {
  value: number | null;
  onValueChange: (value: number | null) => void;
  min?: number | undefined;
  max?: number | undefined;
  step?: number | undefined;
  /** Allowed decimal places; 0 forces integers. */
  precision?: number | undefined;
  /** Show +/- stepper buttons (44px targets). */
  stepper?: boolean | undefined;
  /** Unit rendered after the value, e.g. "kg" or "%". */
  unit?: string | undefined;
  labels?: Partial<NumberInputLabels> | undefined;
}

function clamp(value: number, min: number | undefined, max: number | undefined): number {
  let next = value;
  if (min !== undefined) next = Math.max(min, next);
  if (max !== undefined) next = Math.min(max, next);
  return next;
}

function roundTo(value: number, precision: number): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

/** Numeric field with keyboard stepping (arrows, shift for x10), clamping and optional +/- buttons. */
export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(
  (
    {
      value,
      onValueChange,
      min,
      max,
      step = 1,
      precision = 2,
      stepper,
      unit,
      labels: labelOverrides,
      className,
      disabled,
      id,
      onKeyDown,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const generatedId = useId();
    const inputId = id ?? generatedId;

    const commit = (next: number | null) => {
      onValueChange(next === null ? null : roundTo(clamp(next, min, max), precision));
    };

    const onChange = (event: ChangeEvent<HTMLInputElement>) => {
      const raw = event.target.value.trim();
      if (raw === '' || raw === '-') {
        onValueChange(null);
        return;
      }
      const parsed = Number(raw.replace(/,/g, ''));
      if (Number.isNaN(parsed)) return;
      onValueChange(precision === 0 ? Math.trunc(parsed) : parsed);
    };

    const stepBy = (direction: 1 | -1, multiplier = 1) => {
      commit((value ?? min ?? 0) + direction * step * multiplier);
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
      onKeyDown?.(event);
      if (event.defaultPrevented) return;
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        stepBy(event.key === 'ArrowUp' ? 1 : -1, event.shiftKey ? 10 : 1);
      }
    };

    const field = (
      <Input
        ref={ref}
        id={inputId}
        type="text"
        inputMode={precision === 0 ? 'numeric' : 'decimal'}
        role="spinbutton"
        aria-valuenow={value ?? undefined}
        aria-valuemin={min}
        aria-valuemax={max}
        value={value === null ? '' : String(value)}
        onChange={onChange}
        onBlur={() => commit(value)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        suffix={unit ? <span className="pr-1">{unit}</span> : undefined}
        className={cn('tabular-nums', stepper && 'rounded-none text-center', className)}
        {...props}
      />
    );
    if (!stepper) return field;
    const buttonClasses = cn(
      'border-input duration-fast flex size-10 min-h-10 shrink-0 items-center justify-center border bg-background text-foreground transition-colors',
      'hover:bg-muted focus-visible:ring-ring outline-none focus-visible:z-10 focus-visible:ring-2',
      'disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4',
      'dark:bg-card',
    );
    return (
      <div className="flex w-full">
        <button
          type="button"
          className={cn(buttonClasses, 'rounded-l-md border-r-0')}
          aria-label={labels.decrement}
          aria-controls={inputId}
          disabled={Boolean(disabled) || (min !== undefined && value !== null && value <= min)}
          onClick={() => stepBy(-1)}
        >
          <Minus />
        </button>
        <div className="flex-1">{field}</div>
        <button
          type="button"
          className={cn(buttonClasses, 'rounded-r-md border-l-0')}
          aria-label={labels.increment}
          aria-controls={inputId}
          disabled={Boolean(disabled) || (max !== undefined && value !== null && value >= max)}
          onClick={() => stepBy(1)}
        >
          <Plus />
        </button>
      </div>
    );
  },
);
NumberInput.displayName = 'NumberInput';
