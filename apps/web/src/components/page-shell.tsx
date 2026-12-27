import { cn } from '@/lib/cn';
import { Breadcrumbs, type BreadcrumbCrumb } from '@pravah/ui-web/components/breadcrumb';
import { PageHeader } from '@pravah/ui-web/components/page-header';
import { getTranslations } from 'next-intl/server';
import { type ReactNode } from 'react';

export interface PageShellProps {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  /** The trail above the title; the last crumb is the current page and carries no link. */
  readonly breadcrumbs?: readonly BreadcrumbCrumb[];
  /** Primary and secondary actions on the trailing edge (they wrap on phones). */
  readonly actions?: ReactNode;
  /** A status chip next to the title. */
  readonly badge?: ReactNode;
  /** Tabs or filters under the header. */
  readonly toolbar?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}

/**
 * Every dashboard, account and admin page: breadcrumbs, a title with optional badge, actions and
 * a toolbar row, then the content. Keeps headings (one `h1` per page) and spacing consistent.
 */
export async function PageShell({
  title,
  description,
  breadcrumbs,
  actions,
  badge,
  toolbar,
  children,
  className,
}: PageShellProps) {
  const t = await getTranslations('common.a11y');
  return (
    <div className={cn('flex flex-1 flex-col', className)}>
      <PageHeader
        title={title}
        description={description}
        badge={badge}
        actions={actions}
        breadcrumbs={
          breadcrumbs && breadcrumbs.length > 0 ? (
            <Breadcrumbs items={breadcrumbs} label={t('breadcrumb')} />
          ) : undefined
        }
      >
        {toolbar}
      </PageHeader>
      {children}
    </div>
  );
}
