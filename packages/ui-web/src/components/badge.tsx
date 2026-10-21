import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';

export const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border font-medium whitespace-nowrap [&_svg]:size-3',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground border-transparent',
        secondary: 'bg-secondary text-secondary-foreground border-transparent',
        outline: 'border-border text-foreground',
        success: 'bg-success/15 text-success dark:text-success border-transparent',
        warning: 'bg-warning/20 dark:text-warning border-transparent text-amber-700',
        destructive: 'bg-destructive/15 text-destructive border-transparent',
        info: 'bg-info/15 text-info border-transparent',
        accent: 'bg-accent/20 text-saffron-700 dark:text-accent border-transparent',
      },
      size: {
        sm: 'text-2xs px-2 py-0.5',
        md: 'px-2.5 py-0.5 text-xs',
        lg: 'px-3 py-1 text-sm',
      },
    },
    defaultVariants: { variant: 'default', size: 'md' },
  },
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {
  /** Leading status dot in the badge's own color. */
  dot?: boolean | undefined;
  icon?: ReactNode;
}

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, variant, size, dot, icon, children, ...props }, ref) => (
    <span ref={ref} className={cn(badgeVariants({ variant, size }), className)} {...props}>
      {dot ? <span aria-hidden="true" className="size-1.5 rounded-full bg-current" /> : null}
      {icon}
      {children}
    </span>
  ),
);
Badge.displayName = 'Badge';
