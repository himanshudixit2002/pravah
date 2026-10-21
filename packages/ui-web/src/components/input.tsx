'use client';

import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';

export const inputVariants = cva(
  [
    'flex w-full min-w-0 rounded-md border bg-background text-foreground shadow-xs',
    'duration-fast ease-standard transition-[border-color,box-shadow,background-color]',
    'placeholder:text-muted-foreground',
    'focus-visible:border-ring focus-visible:ring-ring/40 outline-none focus-visible:ring-2',
    'disabled:bg-muted disabled:cursor-not-allowed disabled:opacity-60',
    'read-only:bg-muted/50',
    'aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/30',
    'file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground',
    'dark:bg-card',
  ],
  {
    variants: {
      size: {
        sm: 'h-8 min-h-8 px-2.5 text-xs pointer-coarse:min-h-11',
        md: 'h-10 min-h-10 px-3 text-sm pointer-coarse:min-h-11',
        lg: 'h-11 min-h-11 px-4 text-base',
      },
      state: {
        default: 'border-input',
        error: 'border-destructive focus-visible:ring-destructive/30',
        success: 'border-success focus-visible:ring-success/30',
      },
    },
    defaultVariants: { size: 'md', state: 'default' },
  },
);

export interface InputProps
  extends
    Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'prefix'>,
    VariantProps<typeof inputVariants> {
  /** Decorates the left edge; non-interactive (icon or short text). */
  prefix?: ReactNode;
  /** Decorates the right edge; may be interactive (a clear button). */
  suffix?: ReactNode;
  /** Shorthand for `state="error"` plus `aria-invalid`. */
  invalid?: boolean | undefined;
  wrapperClassName?: string | undefined;
}

/** Text input with optional prefix/suffix adornments and every validation state. */
export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, size, state, prefix, suffix, invalid, wrapperClassName, ...props }, ref) => {
    const resolvedState = invalid ? 'error' : state;
    const input = (
      <input
        ref={ref}
        className={cn(
          inputVariants({ size, state: resolvedState }),
          prefix ? 'pl-9' : null,
          suffix ? 'pr-9' : null,
          className,
        )}
        aria-invalid={invalid ? true : props['aria-invalid']}
        {...props}
      />
    );
    if (!prefix && !suffix) return input;
    return (
      <div className={cn('relative flex w-full items-center', wrapperClassName)}>
        {prefix ? (
          <span className="text-muted-foreground pointer-events-none absolute left-3 flex items-center text-sm [&_svg]:size-4">
            {prefix}
          </span>
        ) : null}
        {input}
        {suffix ? (
          <span className="text-muted-foreground absolute right-2 flex items-center text-sm [&_svg]:size-4">
            {suffix}
          </span>
        ) : null}
      </div>
    );
  },
);
Input.displayName = 'Input';
