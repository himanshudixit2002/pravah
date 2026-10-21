import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import { cn } from '../lib/cn';

export interface EmptyStateProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Primary call to action, typically a `Button`. */
  action?: ReactNode;
  secondaryAction?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | undefined;
}

/** A thoughtful "nothing here yet" with a next step. Never leave a list blank. */
export const EmptyState = forwardRef<HTMLDivElement, EmptyStateProps>(
  (
    { icon, title, description, action, secondaryAction, size = 'md', className, ...props },
    ref,
  ) => (
    <div
      ref={ref}
      role="status"
      className={cn(
        'border-border bg-card/50 flex flex-col items-center justify-center rounded-xl border border-dashed text-center',
        size === 'sm' && 'gap-2 px-4 py-8',
        size === 'md' && 'gap-3 px-6 py-12',
        size === 'lg' && 'gap-4 px-8 py-20',
        className,
      )}
      {...props}
    >
      <div
        aria-hidden="true"
        className={cn(
          'bg-primary/10 text-primary motion-safe:animate-rise flex items-center justify-center rounded-full',
          size === 'sm' ? 'size-10 [&_svg]:size-5' : 'size-14 [&_svg]:size-7',
        )}
      >
        {icon ?? <Inbox />}
      </div>
      <div className="max-w-sm space-y-1">
        <h3
          className={cn(
            'font-display font-semibold text-foreground',
            size === 'sm' ? 'text-sm' : 'text-lg',
          )}
        >
          {title}
        </h3>
        {description ? <p className="text-muted-foreground text-sm">{description}</p> : null}
      </div>
      {action || secondaryAction ? (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  ),
);
EmptyState.displayName = 'EmptyState';
