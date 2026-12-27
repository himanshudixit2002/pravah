import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PublicPageBody, PublicPageHeader } from '@/features/public/components/public-page-header';
import { loadRecentSearches, isSignedIn } from '@/features/public/data/personal';
import { DirectoryFilterBar } from '@/features/public/directory/directory-filter-bar';
import { parseSearchFilters, type SearchFilters } from '@/features/public/model/directory-filters';
import { valueOr } from '@/features/public/model/loaded';
import { PUBLIC_PATHS, searchPath } from '@/features/public/model/paths';
import { buildPageMetadata } from '@/features/public/model/seo';
import { SearchPageBox } from '@/features/public/search/search-page-box';
import { SearchKindTabs, SearchResults } from '@/features/public/search/search-results';

type SearchPageProps = PageProps<'/search'>;

const CURSOR_MAX = 1000;

function cursorOf(params: Record<string, string | string[] | undefined>): string | null {
  const raw = params.cursor;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value ? value.slice(0, CURSOR_MAX) : null;
}

export async function generateMetadata({ searchParams }: SearchPageProps): Promise<Metadata> {
  const [t, filters] = await Promise.all([getTranslations('public.search'), searchParams.then(parseSearchFilters)]);
  // Result pages are personal and endless: useful to visitors, thin for search engines.
  return buildPageMetadata({
    title: filters.query ? t('resultsFor', { query: filters.query }) : t('title'),
    description: t('promptDescription'),
    path: filters.query ? searchPath(filters.query) : PUBLIC_PATHS.search,
    noIndex: true,
  });
}

async function PersonalSearchBox({ filters }: { readonly filters: SearchFilters }) {
  const [recent, signedIn] = await Promise.all([loadRecentSearches(), isSignedIn()]);
  return <SearchPageBox query={filters.query} recent={recent ? valueOr(recent, []) : []} signedIn={signedIn} />;
}

/** `/search?q=`: results across businesses, products and offers, with the directory's filters. */
export default async function SearchPage({ searchParams }: SearchPageProps) {
  const [t, params] = await Promise.all([getTranslations('public.search'), searchParams]);
  const filters = parseSearchFilters(params);
  return (
    <>
      <PublicPageHeader
        title={filters.query ? t('resultsFor', { query: filters.query }) : t('prompt')}
        description={filters.query ? undefined : t('promptDescription')}
      />
      <PublicPageBody className="space-y-6">
        <div className="max-w-3xl">
          <Suspense fallback={<SearchPageBox query={filters.query} recent={[]} signedIn={false} />}>
            <PersonalSearchBox filters={filters} />
          </Suspense>
        </div>
        {filters.query ? (
          <>
            <SearchKindTabs filters={filters} />
            <DirectoryFilterBar mode="search" />
            <SearchResults filters={filters} cursor={cursorOf(params)} />
          </>
        ) : null}
      </PublicPageBody>
    </>
  );
}
