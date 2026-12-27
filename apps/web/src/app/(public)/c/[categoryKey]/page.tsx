import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { CategoryView } from '@/features/public/category/category-view';
import { JsonLd } from '@/features/public/components/json-ld';
import { NotConnectedState } from '@/features/public/components/not-connected-state';
import { PublicPageBody, PublicPageHeader } from '@/features/public/components/public-page-header';
import { loadCategoryPage, loadJsonLd } from '@/features/public/data/queries';
import { activeFilterCount, parseDirectoryFilters } from '@/features/public/model/directory-filters';
import { valueOr } from '@/features/public/model/loaded';
import { localized } from '@/features/public/model/localized';
import { categoryPath, PUBLIC_PATHS } from '@/features/public/model/paths';
import { buildPageMetadata } from '@/features/public/model/seo';

type CategoryPageProps = PageProps<'/c/[categoryKey]'>;

const CATEGORY_KEY = /^[a-z][a-z0-9_]{0,59}$/;

async function read({ params, searchParams }: CategoryPageProps) {
  const [{ categoryKey }, query] = await Promise.all([params, searchParams]);
  if (!CATEGORY_KEY.test(categoryKey)) notFound();
  const filters = parseDirectoryFilters(query);
  return { categoryKey, filters, page: await loadCategoryPage(categoryKey, { ...filters, category: categoryKey }, null) };
}

export async function generateMetadata(props: CategoryPageProps): Promise<Metadata> {
  const [{ categoryKey, filters, page }, t, tDirectory, locale] = await Promise.all([
    read(props),
    getTranslations('public.category'),
    getTranslations('public.directory'),
    getLocale(),
  ]);
  if (page.status === 'ready' && page.value === null) return {};
  const name = page.status === 'ready' && page.value ? localized(page.value.category.name, locale) : tDirectory('title');
  return buildPageMetadata({
    title: name,
    description: t('metaDescription', { category: name }),
    path: categoryPath(categoryKey),
    noIndex: page.status !== 'ready' || activeFilterCount(filters) > 0,
  });
}

/** `/c/[categoryKey]`: a category landing page (marketplace `GetCategoryPage`). */
export default async function CategoryPage(props: CategoryPageProps) {
  const [{ categoryKey, filters, page }, tCommon, tDirectory, locale] = await Promise.all([
    read(props),
    getTranslations('public.common'),
    getTranslations('public.directory'),
    getLocale(),
  ]);
  if (page.status === 'not-connected') {
    return (
      <>
        <PublicPageHeader title={tDirectory('title')} description={tDirectory('description')} />
        <PublicPageBody>
          <NotConnectedState size="lg" />
        </PublicPageBody>
      </>
    );
  }
  const view = page.value;
  if (!view) notFound();
  const jsonLd = await loadJsonLd({ page: 'category', categoryKey });
  const name = localized(view.category.name, locale);
  return (
    <>
      <JsonLd json={valueOr(jsonLd, null)} />
      <PublicPageHeader
        title={name}
        breadcrumbs={[
          { label: tCommon('home'), href: PUBLIC_PATHS.home },
          { label: tDirectory('title'), href: PUBLIC_PATHS.businesses },
          ...view.trail.slice(0, -1).map((crumb) => ({ label: localized(crumb.name, locale), href: crumb.href })),
          { label: name },
        ]}
      />
      <PublicPageBody>
        <CategoryView page={view} filters={filters} />
      </PublicPageBody>
    </>
  );
}
