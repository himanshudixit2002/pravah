import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { UpgradePrompt } from '@/components/dashboard/upgrade-prompt';
import { PageShell } from '@/components/page-shell';
import { emptyProductForm } from '@/features/catalog/product-form/form-model';
import { catalogRoutes } from '@/features/catalog/routes';
import { ProductEditorView } from '@/features/catalog/server/editor-page';
import { loadProductEditor, loadProductsRemaining } from '@/features/catalog/server/load';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.catalog.product');
  return { title: t('newTitle') };
}

/**
 * A new product. When the plan's product limit is used up the page shows the upgrade prompt
 * instead of a form that could never be saved.
 */
export default async function NewProductPage({ params }: PageProps<'/app/[orgSlug]/products/new'>) {
  const { orgSlug } = await params;
  const [data, remaining, t] = await Promise.all([
    loadProductEditor(orgSlug, null),
    loadProductsRemaining(orgSlug),
    getTranslations('dashboard.catalog.product'),
  ]);
  if (!data.permissions.manage) notFound();
  const breadcrumbs = [
    { label: t('breadcrumb'), href: catalogRoutes.products(orgSlug) },
    { label: t('newTitle') },
  ];
  if (remaining !== null && remaining <= 0) {
    return (
      <PageShell title={t('newTitle')} breadcrumbs={breadcrumbs}>
        <UpgradePrompt orgSlug={orgSlug} target={{ kind: 'limit', limit: 'products', needed: 1 }} />
      </PageShell>
    );
  }
  return (
    <PageShell title={t('newTitle')} description={t('newDescription')} breadcrumbs={breadcrumbs}>
      <ProductEditorView
        orgSlug={orgSlug}
        data={data}
        initialValues={emptyProductForm({ unit: 'pcs' })}
      />
    </PageShell>
  );
}
