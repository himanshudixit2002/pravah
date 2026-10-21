import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export type TimelineTone = 'default' | 'primary' | 'success' | 'warning' | 'destructive' | 'info';

export interface TimelineItem {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  /** Already formatted in the org timezone. */
  time?: ReactNode;
  icon?: ReactNode;
  tone?: TimelineTone | undefined;
}

export interface TimelineProps extends HTMLAttributes<HTMLOListElement> {
  items: readonly TimelineItem[];
  /** Puts time in a left column on wide screens. */
  layout?: 'stacked' | 'split' | undefined;
}

const TONE_CLASSES: Record<TimelineTone, string> = {
  default: 'border-border bg-card text-muted-foreground',
  primary: 'border-primary bg-primary/10 text-primary',
  success: 'border-success bg-success/10 text-success',
  warning: 'border-warning bg-warning/15 text-amber-700 dark:text-warning',
  destructive: 'border-destructive bg-destructive/10 text-destructive',
  info: 'border-info bg-info/10 text-info',
};

/** Activity feed / audit trail with a vertical rail. */
export const Timeline = forwardRef<HTMLOListElement, TimelineProps>(
  ({ items, layout = 'stacked', className, ...props }, ref) => (
    <ol ref={ref} className={cn('relative flex flex-col', className)} {...props}>
      {items.map((item, index) => (
        <li key={item.id} className="relative flex gap-4 pb-8 last:pb-0">
          {index < items.length - 1 ? (
            <span
              aria-hidden="true"
              className="bg-border absolute top-8 left-4 h-[calc(100%-1.5rem)] w-px -translate-x-1/2"
            />
          ) : null}
          {layout === 'split' && item.time ? (
            <span className="text-muted-foreground hidden w-28 shrink-0 pt-1.5 text-right text-xs tabular-nums sm:block">
              {item.time}
            </span>
          ) : null}
          <span
            aria-hidden="true"
            className={cn(
              'relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border-2 [&_svg]:size-4',
              TONE_CLASSES[item.tone ?? 'default'],
            )}
          >
            {item.icon ?? <span className="size-2 rounded-full bg-current" />}
          </span>
          <div className="min-w-0 flex-1 pt-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <p className="text-sm font-medium text-foreground">{item.title}</p>
              {item.time ? (
                <span
                  className={cn(
                    'text-muted-foreground text-xs tabular-nums',
                    layout === 'split' && 'sm:hidden',
                  )}
                >
                  {item.time}
                </span>
              ) : null}
            </div>
            {item.description ? (
              <div className="text-muted-foreground mt-0.5 text-sm">{item.description}</div>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  ),
);
Timeline.displayName = 'Timeline';
