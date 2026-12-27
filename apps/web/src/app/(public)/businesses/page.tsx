import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PublicPageBody, PublicPageHeader } from '@/features/public/components/public-page-header';
import { DirectoryView } from '@/features/public/directory/directory-view';
import { activeFilterCount, parseDirectoryFilters } from '@/features/public/model/directory-filters';
import { PUBLIC_PATHS } from '@/features/public/model/paths';
import { buildPageMetadata } from '@/features/public/model/seo';

type DirectoryPageProps = PageProps<'/businesses'>;

export async function generateMetadata({ searchParams }: DirectoryPageProps): Promise<Metadata> {
  const [t, filters] = await Promise.all([
    getTranslations('public.directory'),
    searchParams.then((params) => parseDirectoryFilters(params)),
  ]);
  // Filtered variants are thin duplicates of the directory: canonical points at the bare page.
  return buildPageMetadata({
    title: t('title'),
    description: t('description'),
    path: PUBLIC_PATHS.businesses,
    noIndex: activeFilterCount(filters) > 0 || filters.near !== null,
  });
}

/** `/businesses`: the public business directory (SPEC "Discovery"). */
export default async function DirectoryPage({ searchParams }: DirectoryPageProps) {
  const [t, filters] = await Promise.all([
    getTranslations('public.directory'),
    searchParams.then((params) => parseDirectoryFilters(params)),
  ]);
  return (
    <>
      <PublicPageHeader title={t('title')} description={t('description')} />
      <PublicPageBody>
        <DirectoryView filters={filters} />
      </PublicPageBody>
    </>
  );
}
