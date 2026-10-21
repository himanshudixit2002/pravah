import { forwardRef, type SVGAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';

const spinnerVariants = cva('animate-spin-slow motion-reduce:animate-pulse-soft shrink-0', {
  variants: {
    size: { xs: 'size-3', sm: 'size-4', md: 'size-5', lg: 'size-8', xl: 'size-12' },
    tone: {
      current: 'text-current',
      primary: 'text-primary',
      muted: 'text-muted-foreground',
    },
  },
  defaultVariants: { size: 'md', tone: 'current' },
});

export interface SpinnerProps
  extends Omit<SVGAttributes<SVGSVGElement>, 'children'>, VariantProps<typeof spinnerVariants> {
  /** Accessible name; omit (or pass empty) when a parent already announces loading. */
  label?: string | undefined;
}

const DEFAULT_LABEL = 'Loading';

/** Indeterminate progress indicator. Prefer `Skeleton` for content placeholders. */
export const Spinner = forwardRef<SVGSVGElement, SpinnerProps>(
  ({ className, size, tone, label = DEFAULT_LABEL, ...props }, ref) => (
    <svg
      ref={ref}
      viewBox="0 0 24 24"
      fill="none"
      role={label ? 'status' : 'presentation'}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      className={cn(spinnerVariants({ size, tone }), className)}
      {...props}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" opacity="0.2" />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  ),
);
Spinner.displayName = 'Spinner';
