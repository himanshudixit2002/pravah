import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface PageHeaderProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title: ReactNode;
  description?: ReactNode;
  /** Usually a `<Breadcrumb>`; rendered above the title. */
  breadcrumbs?: ReactNode;
  /** Buttons on the trailing edge; wrap on phones. */
  actions?: ReactNode;
  /** Badge or status chip next to the title. */
  badge?: ReactNode;
  /** Secondary row below the header, e.g. tabs or filters. */
  children?: ReactNode;
}

export const PageHeader = forwardRef<HTMLElement, PageHeaderProps>(
  ({ title, description, breadcrumbs, actions, badge, children, className, ...props }, ref) => (
    <header ref={ref} className={cn('flex flex-col gap-4 pb-6', className)} {...props}>
      {breadcrumbs}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl leading-tight font-bold tracking-tight text-foreground sm:text-3xl">
              {title}
            </h1>
            {badge}
          </div>
          {description ? (
            <p className="text-muted-foreground max-w-2xl text-sm sm:text-base">{description}</p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
        ) : null}
      </div>
      {children}
    </header>
  ),
);
PageHeader.displayName = 'PageHeader';
