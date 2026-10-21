import { forwardRef, useId, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface SectionProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Visual treatment: plain stack, or a card with the header inside. */
  variant?: 'plain' | 'card' | undefined;
  headingLevel?: 2 | 3 | 4 | undefined;
}

/** Labelled region of a page. The heading becomes the section's accessible name. */
export const Section = forwardRef<HTMLElement, SectionProps>(
  (
    {
      title,
      description,
      actions,
      variant = 'plain',
      headingLevel = 2,
      className,
      children,
      ...props
    },
    ref,
  ) => {
    const headingId = useId();
    const Heading = `h${headingLevel}` as const;
    return (
      <section
        ref={ref}
        aria-labelledby={title ? headingId : undefined}
        className={cn(
          'flex flex-col gap-4',
          variant === 'card' &&
            'border-border bg-card text-card-foreground rounded-xl border p-6 shadow-sm',
          className,
        )}
        {...props}
      >
        {title || actions ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              {title ? (
                <Heading
                  id={headingId}
                  className="font-display text-lg leading-tight font-semibold tracking-tight text-foreground"
                >
                  {title}
                </Heading>
              ) : null}
              {description ? <p className="text-muted-foreground text-sm">{description}</p> : null}
            </div>
            {actions ? (
              <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
            ) : null}
          </div>
        ) : null}
        {children}
      </section>
    );
  },
);
Section.displayName = 'Section';
