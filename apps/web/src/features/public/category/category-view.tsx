import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { Store } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { CardRail, CardRailItem, PageSection } from '../components/page-section';
import { ProductCard } from '../components/product-card';
import { BusinessResults } from '../directory/business-results';
import { DirectoryFilterBar } from '../directory/directory-filter-bar';
import { serializeDirectoryFilters, type DirectoryFilters } from '../model/directory-filters';
import { localized } from '../model/localized';
import { type CategoryPageView } from '../model/types';

/**
 * A category landing page body: subcategory chips, the filtered business list (the directory's
 * virtualised results, scoped to this category and its subcategories) and popular products.
 */
export async function CategoryView({
  page,
  filters,
}: {
  readonly page: CategoryPageView;
  readonly filters: DirectoryFilters;
}) {
  const [t, locale] = await Promise.all([getTranslations('public.category'), getLocale()]);
  const scoped = { ...filters, category: page.category.key, view: 'list' as const };
  const queryString = serializeDirectoryFilters(scoped).toString();
  return (
    <div className="space-y-12">
      {page.children.length > 0 ? (
        <nav aria-label={t('subcategories')}>
          <ul className="flex flex-wrap gap-2">
            {page.children.map((child) => (
              <li key={child.key}>
                <Link
                  href={child.href as Route}
                  className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {localized(child.name, locale)}
                  <span className="text-xs text-muted-foreground tabular-nums">{child.businessCount}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      <PageSection id="category-businesses" title={t('businesses')}>
        <div className="space-y-6">
          <DirectoryFilterBar mode="directory" />
          {page.businesses.items.length === 0 ? (
            <EmptyState size="lg" icon={<Store aria-hidden="true" />} title={t('empty.title')} description={t('empty.description')} />
          ) : (
            <BusinessResults key={queryString} initial={page.businesses} queryString={queryString} />
          )}
        </div>
      </PageSection>
      {page.products.length > 0 ? (
        <PageSection id="category-products" title={t('products')}>
          <CardRail>
            {page.products.map((product) => (
              <CardRailItem key={product.id}>
                <ProductCard product={product} />
              </CardRailItem>
            ))}
          </CardRail>
        </PageSection>
      ) : null}
    </div>
  );
}
