import { cn } from '@/lib/cn';
import { Breadcrumbs, type BreadcrumbCrumb } from '@pravah/ui-web/components/breadcrumb';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';

/**
 * The top band of a public page: breadcrumbs, the page's only `h1`, a lead paragraph and optional
 * actions, over a soft brand gradient that stays legible in both themes.
 */
export function PublicPageHeader({
  title,
  description,
  breadcrumbs,
  actions,
  eyebrow,
  className,
}: {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly breadcrumbs?: readonly BreadcrumbCrumb[];
  readonly actions?: ReactNode;
  readonly eyebrow?: ReactNode;
  readonly className?: string;
}) {
  const t = useTranslations('public.common');
  return (
    <header className={cn('relative isolate overflow-hidden border-b border-border', className)}>
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-[radial-gradient(900px_400px_at_0%_0%,color-mix(in_oklab,var(--color-primary)_14%,transparent),transparent_70%),radial-gradient(700px_380px_at_100%_0%,color-mix(in_oklab,var(--color-accent)_14%,transparent),transparent_70%)]"
      />
      <div className="mx-auto flex w-full max-w-screen-xl flex-col gap-4 px-4 py-10 sm:px-6 sm:py-14">
        {breadcrumbs && breadcrumbs.length > 0 ? <Breadcrumbs items={breadcrumbs} label={t('breadcrumb')} /> : null}
        {eyebrow ? <div className="text-sm font-semibold text-primary">{eyebrow}</div> : null}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-3xl space-y-3">
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-balance text-foreground sm:text-4xl lg:text-5xl">
              {title}
            </h1>
            {description ? <p className="text-base text-pretty text-muted-foreground sm:text-lg">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </div>
      </div>
    </header>
  );
}

/** The content column below a page header. */
export function PublicPageBody({ children, className }: { readonly children: ReactNode; readonly className?: string }) {
  return <div className={cn('mx-auto w-full max-w-screen-xl px-4 py-10 sm:px-6 sm:py-12', className)}>{children}</div>;
}
