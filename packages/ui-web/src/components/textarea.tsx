'use client';

import { forwardRef, type TextareaHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean | undefined;
  /** Grows with content instead of showing a scrollbar. */
  autoResize?: boolean | undefined;
  /** Shows "n / max" when `maxLength` is set. */
  showCount?: boolean | undefined;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    { className, invalid, autoResize, showCount, maxLength, value, defaultValue, ...props },
    ref,
  ) => {
    const current =
      typeof value === 'string' ? value : typeof defaultValue === 'string' ? defaultValue : '';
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
        {...props}
      />
    );
    if (!showCount || maxLength === undefined) return textarea;
    return (
      <div className="relative">
        {textarea}
        <span
          className="text-2xs text-muted-foreground pointer-events-none absolute right-2 bottom-1.5 tabular-nums"
          aria-live="polite"
        >
          {current.length} / {maxLength}
        </span>
      </div>
    );
  },
);
Textarea.displayName = 'Textarea';
