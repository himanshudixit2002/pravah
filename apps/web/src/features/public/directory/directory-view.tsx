import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { SearchX } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { NotConnectedState } from '../components/not-connected-state';
import { loadCategories, loadDirectory, loadDirectoryMap } from '../data/queries';
import { serializeDirectoryFilters, type DirectoryFilters } from '../model/directory-filters';
import { valueOr } from '../model/loaded';
import { BusinessResults } from './business-results';
import { DirectoryFilterBar } from './directory-filter-bar';
import { DirectoryMap } from './directory-map';

/** The filters' query string without the view, so list and map share one cache entry per filter set. */
function resultsQuery(filters: DirectoryFilters): string {
  return serializeDirectoryFilters({ ...filters, view: 'list' }).toString();
}

async function Results({ filters }: { readonly filters: DirectoryFilters }) {
  const t = await getTranslations('public.directory');
  if (filters.view === 'map') {
    const points = await loadDirectoryMap(filters);
    if (points.status === 'not-connected') return <NotConnectedState section={t('view.map')} />;
    return <DirectoryMap points={points.value} />;
  }
  const page = await loadDirectory(filters, null);
  if (page.status === 'not-connected') return <NotConnectedState section={t('title')} />;
  if (page.value.items.length === 0) {
    return <EmptyState size="lg" icon={<SearchX aria-hidden="true" />} title={t('empty.title')} description={t('empty.description')} />;
  }
  const query = resultsQuery(filters);
  return <BusinessResults key={query} initial={page.value} queryString={query} />;
}

/** `/businesses`: URL-synced filters over a virtualised list or the map view. */
export async function DirectoryView({ filters }: { readonly filters: DirectoryFilters }) {
  const categories = await loadCategories();
  return (
    <div className="space-y-6">
      <DirectoryFilterBar mode="directory" categories={valueOr(categories, [])} showViewToggle />
      <Results filters={filters} />
    </div>
  );
}
