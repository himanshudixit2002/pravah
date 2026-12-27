import { cn } from '@/lib/cn';
import { ArrowRight } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { type ReactNode } from 'react';

/**
 * A titled band of a public page (home sections, storefront sections): heading, optional lead and
 * a "View all" link on the trailing edge. The heading gives the region its accessible name.
 */
export function PageSection({
  id,
  title,
  description,
  viewAll,
  children,
  className,
}: {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly viewAll?: { readonly href: string; readonly label: string };
  readonly children: ReactNode;
  readonly className?: string;
}) {
  const headingId = `${id}-heading`;
  return (
    <section id={id} aria-labelledby={headingId} className={cn('scroll-mt-24', className)}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="max-w-2xl space-y-1">
          <h2 id={headingId} className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {title}
          </h2>
          {description ? <p className="text-sm text-muted-foreground sm:text-base">{description}</p> : null}
        </div>
        {viewAll ? (
          <Link
            href={viewAll.href as Route}
            className="inline-flex items-center gap-1 rounded-md text-sm font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {viewAll.label}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** Horizontal scroll-snap rail on phones, a grid from tablets up. */
export function CardRail({ children, className }: { readonly children: ReactNode; readonly className?: string }) {
  return (
    <ul
      className={cn(
        'no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3 xl:grid-cols-4',
        className,
      )}
    >
      {children}
    </ul>
  );
}

export function CardRailItem({ children }: { readonly children: ReactNode }) {
  return <li className="w-[82%] shrink-0 snap-start sm:w-auto">{children}</li>;
}
