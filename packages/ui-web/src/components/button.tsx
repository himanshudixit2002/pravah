'use client';

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Slot } from 'radix-ui';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';
import { Spinner } from './spinner';

export const buttonVariants = cva(
  [
    'group/button relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap',
    'rounded-md text-sm font-medium select-none',
    'duration-fast ease-standard transition-[transform,background-color,color,border-color,box-shadow]',
    'focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
    'active:scale-[0.98] motion-reduce:active:scale-100',
    'disabled:pointer-events-none disabled:opacity-50',
    'aria-busy:cursor-progress',
    '[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=size-])]:size-4',
  ],
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90 shadow-xs',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80 shadow-xs',
        outline:
          'border-input hover:bg-muted dark:bg-card border bg-background shadow-xs hover:text-foreground',
        ghost: 'hover:bg-muted hover:text-foreground',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90 shadow-xs',
        link: 'text-primary underline-offset-4 hover:underline active:scale-100',
        accent: 'bg-accent text-accent-foreground hover:bg-accent/90 shadow-xs',
      },
      // Every size reaches the 44px touch target on coarse pointers; `lg` has it everywhere.
      size: {
        sm: 'h-8 min-h-8 px-3 text-xs pointer-coarse:min-h-11 [&_svg:not([class*=size-])]:size-3.5',
        md: 'h-10 min-h-10 px-4 py-2 pointer-coarse:min-h-11',
        lg: 'h-11 min-h-11 px-6 text-base',
        icon: 'size-10 min-h-10 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
        'icon-sm':
          'size-8 min-h-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11 [&_svg:not([class*=size-])]:size-3.5',
        'icon-lg': 'size-11 min-h-11 [&_svg:not([class*=size-])]:size-5',
      },
      fullWidth: { true: 'w-full' },
    },
    defaultVariants: { variant: 'default', size: 'md' },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  /** Render the child element instead of a `<button>` (for links). */
  asChild?: boolean | undefined;
  /** Shows a spinner, sets `aria-busy` and blocks interaction while keeping the width stable. */
  loading?: boolean | undefined;
  /** Announced while loading; defaults to the button's own label staying visible. */
  loadingLabel?: string | undefined;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
}

/**
 * The primary action primitive. Every variant covers hover, focus-visible, active, disabled and
 * loading. Use `asChild` to render a Next.js `Link` with button styling.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      fullWidth,
      asChild = false,
      loading = false,
      loadingLabel,
      leadingIcon,
      trailingIcon,
      disabled,
      children,
      type,
      ...props
    },
    ref,
  ) => {
    const classes = cn(buttonVariants({ variant, size, fullWidth }), className);
    if (asChild) {
      return (
        <Slot.Root ref={ref} className={classes} {...props}>
          {children}
        </Slot.Root>
      );
    }
    return (
      <button
        ref={ref}
        type={type ?? 'button'}
        className={classes}
        disabled={Boolean(disabled) || loading}
        aria-busy={loading ? true : undefined}
        aria-disabled={Boolean(disabled) || loading ? true : undefined}
        data-loading={loading ? '' : undefined}
        {...props}
      >
        {loading ? (
          <span className="absolute inset-0 flex items-center justify-center">
            <Spinner size={size === 'sm' || size === 'icon-sm' ? 'sm' : 'md'} label="" />
            {loadingLabel ? <span className="sr-only">{loadingLabel}</span> : null}
          </span>
        ) : null}
        <span
          className={cn('inline-flex items-center justify-center gap-2', loading && 'invisible')}
        >
          {leadingIcon}
          {children}
          {trailingIcon}
        </span>
      </button>
    );
  },
);
Button.displayName = 'Button';
