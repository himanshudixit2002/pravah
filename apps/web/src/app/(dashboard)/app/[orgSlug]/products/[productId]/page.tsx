import { isUuid } from '@pravah/kernel';
import { Card, CardContent } from '@pravah/ui-web/components/card';
import { Archive } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { productToForm } from '@/features/catalog/product-form/form-model';
import { ProductStatusBadge } from '@/features/catalog/products/product-badges';
import { ProductActionsMenu } from '@/features/catalog/products/product-actions-menu';
import { catalogRoutes } from '@/features/catalog/routes';
import { ProductEditorView } from '@/features/catalog/server/editor-page';
import { loadProductEditor } from '@/features/catalog/server/load';

type ProductPageProps = PageProps<'/app/[orgSlug]/products/[productId]'>;

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { orgSlug, productId } = await params;
  if (!isUuid(productId)) return {};
  const data = await loadProductEditor(orgSlug, productId);
  return data.product ? { title: data.product.name } : {};
}

/**
 * One product: the editor (keyed by version, so a save that refreshes the page starts the form
 * from what the server now holds), archive or restore in the header, read-only when archived or
 * when the member may not manage products.
 */
export default async function ProductPage({ params }: ProductPageProps) {
  const { orgSlug, productId } = await params;
  if (!isUuid(productId)) notFound();
  const [data, t] = await Promise.all([
    loadProductEditor(orgSlug, productId),
    getTranslations('dashboard.catalog.product'),
  ]);
  const product = data.product;
  if (!product) notFound();
  const archived = product.status === 'archived';
  const initialValues = productToForm(product, {
    mediaUrls: data.mediaUrls,
    collectionIds: data.memberOf,
  });

  return (
    <PageShell
      title={product.name}
      description={t('editDescription')}
      badge={<ProductStatusBadge status={product.status} />}
      breadcrumbs={[
        { label: t('breadcrumb'), href: catalogRoutes.products(orgSlug) },
        { label: product.name },
      ]}
      actions={
        data.permissions.manage ? (
          <ProductActionsMenu
            orgSlug={orgSlug}
            productId={product.id}
            version={product.version}
            archived={archived}
          />
        ) : null
      }
    >
      <div className="flex flex-col gap-4">
        {archived || !data.permissions.manage ? (
          <Card>
            <CardContent className="flex items-center gap-3 p-4 text-sm text-muted-foreground">
              <Archive aria-hidden="true" className="size-4 shrink-0" />
              {archived ? t('archivedNotice') : t('readOnly')}
            </CardContent>
          </Card>
        ) : null}
        <ProductEditorView
          key={product.version}
          orgSlug={orgSlug}
          data={data}
          initialValues={initialValues}
        />
      </div>
    </PageShell>
  );
}
