import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { queryStringOf, readStockParams } from '@/features/inventory/inventory-params';
import { loadStockPage } from '@/features/inventory/server/load';
import { InventoryNav } from '@/features/inventory/shared/inventory-nav';
import { StockView } from '@/features/inventory/stock/stock-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.inventory');
  return { title: t('title') };
}

/** Stock levels per location, with low-stock badges, adjustments and the barcode stock check. */
export default async function InventoryPage({ params, searchParams }: PageProps<'/app/[orgSlug]/inventory'>) {
  const [{ orgSlug }, query, t] = await Promise.all([params, searchParams, getTranslations('dashboard.inventory')]);
  const filters = readStockParams(query);
  const data = await loadStockPage(orgSlug, filters);
  const queryString = queryStringOf({
    location: filters.locationId,
    q: filters.search,
    low: filters.lowOnly,
  });
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      toolbar={<InventoryNav orgSlug={orgSlug} active="stock" />}
    >
      <StockView
        key={queryString}
        orgSlug={orgSlug}
        locations={data.frame.locations}
        levels={data.levels}
        nextCursor={data.nextCursor}
        query={queryString}
        filters={filters}
        canAdjust={data.frame.access.adjust}
      />
    </PageShell>
  );
}
