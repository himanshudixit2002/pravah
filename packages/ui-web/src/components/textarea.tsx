'use client';

import { forwardRef, useState, type ChangeEvent, type TextareaHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean | undefined;
  /** Grows with content instead of showing a scrollbar. */
  autoResize?: boolean | undefined;
  /** Shows "n / max" when `maxLength` is set. */
  showCount?: boolean | undefined;
}

function lengthOf(value: TextareaProps['value']): number | null {
  if (typeof value === 'string') return value.length;
  if (typeof value === 'number') return String(value).length;
  if (Array.isArray(value)) return value.join(',').length;
  return null;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      className,
      invalid,
      autoResize,
      showCount,
      maxLength,
      value,
      defaultValue,
      onChange,
      ...props
    },
    ref,
  ) => {
    // Uncontrolled usage keeps its own count; controlled usage reads it from `value`.
    const [typedLength, setTypedLength] = useState(() => lengthOf(defaultValue) ?? 0);
    const length = lengthOf(value) ?? typedLength;
    const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
      if (value === undefined) setTypedLength(event.target.value.length);
      onChange?.(event);
    };
    const textarea = (
      <textarea
        ref={ref}
        className={cn(
          'border-input flex min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground shadow-xs',
          'duration-fast ease-standard transition-[border-color,box-shadow]',
          'placeholder:text-muted-foreground',
          'focus-visible:border-ring focus-visible:ring-ring/40 outline-none focus-visible:ring-2',
          'disabled:bg-muted disabled:cursor-not-allowed disabled:opacity-60',
          'aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/30',
          'dark:bg-card',
          autoResize ? 'field-sizing-content resize-none' : 'resize-y',
          className,
        )}
        aria-invalid={invalid ? true : props['aria-invalid']}
        maxLength={maxLength}
        value={value}
        defaultValue={defaultValue}
        onChange={handleChange}
        {...props}
      />
    );
    if (!showCount || maxLength === undefined) return textarea;
    // Announce only when the limit is close, not on every keystroke.
    const nearLimit = maxLength - length <= Math.max(5, Math.ceil(maxLength / 10));
    return (
      <div className="relative">
        {textarea}
        <span
          className="text-2xs text-muted-foreground pointer-events-none absolute right-2 bottom-1.5 tabular-nums"
          aria-live={nearLimit ? 'polite' : 'off'}
        >
          {length} / {maxLength}
        </span>
      </div>
    );
  },
);
Textarea.displayName = 'Textarea';
