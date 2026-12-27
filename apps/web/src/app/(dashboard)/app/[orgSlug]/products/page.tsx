import { Button } from '@pravah/ui-web/components/button';
import { STANDARD_GST_RATES_BP } from '@pravah/tax';
import { FileUp, Package, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { ExportButton } from '@/features/catalog/products/export-button';
import { ProductLimitMeter } from '@/features/catalog/products/limit-meter';
import {
  isFiltered,
  readProductListParams,
  toQueryString,
} from '@/features/catalog/products/list-filters';
import { ProductsTable } from '@/features/catalog/products/products-table';
import { ProductsToolbar } from '@/features/catalog/products/products-toolbar';
import { catalogRoutes } from '@/features/catalog/routes';
import { loadProductsPage } from '@/features/catalog/server/load';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.catalog.products');
  return { title: t('title') };
}

/**
 * The product list: search, filters and sort in the URL, the plan's product limit, bulk edits,
 * import and export. The first page renders on the server; more pages load as the merchant asks.
 */
export default async function ProductsPage({ params, searchParams }: PageProps<'/app/[orgSlug]/products'>) {
  const [{ orgSlug }, query, t] = await Promise.all([
    params,
    searchParams,
    getTranslations('dashboard.catalog.products'),
  ]);
  const listParams = readProductListParams(query);
  const data = await loadProductsPage(orgSlug, listParams);
  const { permissions } = data;
  const filtered = isFiltered(listParams);
  const queryString = toQueryString(listParams);

  const actions = (
    <>
      {permissions.manage ? (
        <Button asChild variant="outline" leadingIcon={<FileUp />}>
          <Link href={catalogRoutes.importProducts(orgSlug)}>{t('import')}</Link>
        </Button>
      ) : null}
      <ExportButton orgSlug={orgSlug} />
      {permissions.manage ? (
        <Button asChild leadingIcon={<Plus />}>
          <Link href={catalogRoutes.newProduct(orgSlug)}>{t('new')}</Link>
        </Button>
      ) : null}
    </>
  );

  if (data.rows.length === 0 && !filtered) {
    return (
      <PageShell title={t('title')} description={t('description')} actions={actions}>
        <div className="flex flex-col gap-4">
          <ProductLimitMeter orgSlug={orgSlug} usage={data.usage} />
          <EmptyPageState
            icon={<Package />}
            title={t('empty.title')}
            description={t('empty.description')}
            action={
              permissions.manage ? (
                <Button asChild leadingIcon={<Plus />}>
                  <Link href={catalogRoutes.newProduct(orgSlug)}>{t('empty.action')}</Link>
                </Button>
              ) : undefined
            }
            secondaryAction={
              permissions.manage ? (
                <Button asChild variant="outline" leadingIcon={<FileUp />}>
                  <Link href={catalogRoutes.importProducts(orgSlug)}>{t('empty.import')}</Link>
                </Button>
              ) : undefined
            }
          />
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      actions={actions}
      toolbar={<ProductsToolbar params={listParams} categories={data.categories} />}
    >
      <div className="flex flex-col gap-4">
        <ProductLimitMeter orgSlug={orgSlug} usage={data.usage} />
        <ProductsTable
          key={queryString}
          orgSlug={orgSlug}
          initialRows={data.rows}
          initialCursor={data.nextCursor}
          query={queryString}
          categories={data.categories}
          taxSlabs={STANDARD_GST_RATES_BP.map(Number)}
          canManage={permissions.manage}
          canPublish={permissions.publish}
          timeZone={data.timeZone}
        />
      </div>
    </PageShell>
  );
}
