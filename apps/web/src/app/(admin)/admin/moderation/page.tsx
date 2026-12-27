import { Skeleton, SkeletonText } from '@pravah/ui-web/components/skeleton';
import { Flag } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { DataTableShell } from '@/components/data-table/data-table-shell';
import { PageShell } from '@/components/page-shell';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { MODERATION_FILTER_KEYS } from '@/features/admin/model/filters';
import { CaseDetail } from '@/features/admin/moderation/case-detail';
import { loadModerationPage } from '@/features/admin/moderation/load-moderation';
import { ModerationFilters } from '@/features/admin/moderation/moderation-filters';
import { ModerationTable } from '@/features/admin/moderation/moderation-table';
import { adminPaths } from '@/features/admin/shared/paths';
import { hrefWith } from '@/features/admin/shared/search-params';
import { UrlSheet } from '@/features/admin/shared/url-sheet';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.admin.items');
  return { title: t('moderation') };
}

/**
 * `/admin/moderation`: reports by content type and status; `?case=<id>` opens one report with its
 * business and the decision (hide, remove or dismiss).
 */
export default async function AdminModerationPage({ searchParams }: PageProps<'/admin/moderation'>) {
  const [query, t, tNav] = await Promise.all([
    searchParams,
    getTranslations('admin.moderation'),
    getTranslations('nav.admin.items'),
  ]);
  const data = await loadModerationPage(query);
  const path = adminPaths.moderation();
  const openQueue = data.filters.status === 'open';
  return (
    <PageShell title={tNav('moderation')} description={t('description')}>
      <DataTableShell
        paging={{ kind: 'cursor', nextCursor: data.page.nextCursor }}
        filterKeys={MODERATION_FILTER_KEYS}
        filters={<ModerationFilters />}
      >
        {data.page.items.length === 0 ? (
          <EmptyPageState
            icon={<Flag />}
            title={openQueue ? t('emptyOpenTitle') : t('emptyTitle')}
            description={openQueue ? t('emptyOpenDescription') : t('emptyDescription')}
          />
        ) : (
          <ModerationTable
            cases={data.page.items}
            selectedId={data.selectedId}
            caseHref={(id) => hrefWith(path, query, { case: id })}
          />
        )}
      </DataTableShell>
      {data.selectedId ? (
        <UrlSheet param="case" title={t('case.title')}>
          {data.selected ? (
            <Suspense
              key={data.selected.id}
              fallback={
                <div className="grid gap-4" aria-busy="true">
                  <Skeleton className="h-6 w-40" />
                  <SkeletonText lines={6} />
                </div>
              }
            >
              <CaseDetail report={data.selected} />
            </Suspense>
          ) : (
            <p className="text-sm text-muted-foreground">{t('case.notFound')}</p>
          )}
        </UrlSheet>
      ) : null}
    </PageShell>
  );
}
