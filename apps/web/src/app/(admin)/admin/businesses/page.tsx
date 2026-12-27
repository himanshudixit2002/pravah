import { Building2 } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { DataTableShell } from '@/components/data-table/data-table-shell';
import { PageShell } from '@/components/page-shell';
import { EmptyPageState } from '@/components/states/empty-page-state';
import {
  BusinessDetailPanel,
  BusinessDetailSkeleton,
} from '@/features/admin/businesses/business-detail-panel';
import { BusinessFilters } from '@/features/admin/businesses/business-filters';
import { BusinessesTable } from '@/features/admin/businesses/businesses-table';
import { loadBusinessesPage } from '@/features/admin/businesses/load-businesses';
import { BUSINESS_FILTER_KEYS } from '@/features/admin/model/filters';
import { adminPaths } from '@/features/admin/shared/paths';
import { hrefWith } from '@/features/admin/shared/search-params';
import { UrlSheet } from '@/features/admin/shared/url-sheet';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.admin.items');
  return { title: t('businesses') };
}

/**
 * `/admin/businesses`: search and filter every business; `?business=<id>` opens its detail drawer
 * (plan, usage, verification, plan change, suspend or reactivate, view as owner).
 */
export default async function AdminBusinessesPage({
  searchParams,
}: PageProps<'/admin/businesses'>) {
  const [query, locale, t, tNav, tCommon] = await Promise.all([
    searchParams,
    getLocale(),
    getTranslations('admin.businesses'),
    getTranslations('nav.admin.items'),
    getTranslations('admin.common'),
  ]);
  const data = await loadBusinessesPage(query, locale);
  const planNames = Object.fromEntries(data.plans.map((plan) => [plan.code, plan.name]));
  const filtered = Object.keys(query).some((key) => key !== 'business' && key !== 'cursor');
  const path = adminPaths.businesses();

  return (
    <PageShell title={tNav('businesses')} description={t('description')}>
      <DataTableShell
        paging={{ kind: 'cursor', nextCursor: data.page.nextCursor }}
        filterKeys={BUSINESS_FILTER_KEYS}
        searchLabel={t('searchLabel')}
        filters={<BusinessFilters planOptions={data.planOptions} typeOptions={data.typeOptions} />}
      >
        {data.page.items.length === 0 ? (
          <EmptyPageState
            icon={<Building2 />}
            title={filtered ? tCommon('noResultsTitle') : t('emptyTitle')}
            description={filtered ? tCommon('noResultsDescription') : t('emptyDescription')}
          />
        ) : (
          <BusinessesTable
            businesses={data.page.items}
            planNames={planNames}
            selectedId={data.selectedId}
            detailHref={(id) => hrefWith(path, query, { business: id })}
          />
        )}
      </DataTableShell>
      {data.selectedId ? (
        <UrlSheet param="business" title={t('drawer.title')}>
          <Suspense key={data.selectedId} fallback={<BusinessDetailSkeleton />}>
            <BusinessDetailPanel organizationId={data.selectedId} plans={data.plans} />
          </Suspense>
        </UrlSheet>
      ) : null}
    </PageShell>
  );
}
