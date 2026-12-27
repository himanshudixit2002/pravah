import { CATALOG_LIMITS, IMPORT_COLUMNS } from '@pravah/catalog';
import { KIND_RULES } from '@pravah/files';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { ImportWizard } from '@/features/catalog/import/import-wizard';
import { catalogRoutes } from '@/features/catalog/routes';
import { loadCatalogPermissions } from '@/features/catalog/server/load';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.catalog.import');
  return { title: t('title') };
}

/** CSV import with a validation preview; members who may not manage products get a 404. */
export default async function ImportProductsPage({
  params,
}: PageProps<'/app/[orgSlug]/products/import'>) {
  const { orgSlug } = await params;
  const [permissions, t, tProducts] = await Promise.all([
    loadCatalogPermissions(orgSlug),
    getTranslations('dashboard.catalog.import'),
    getTranslations('dashboard.catalog.products'),
  ]);
  if (!permissions.manage) notFound();
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      breadcrumbs={[
        { label: tProducts('title'), href: catalogRoutes.products(orgSlug) },
        { label: t('title') },
      ]}
    >
      <ImportWizard
        orgSlug={orgSlug}
        columns={IMPORT_COLUMNS.map((column) => ({ key: column.key, required: column.required }))}
        accept={['.csv', 'text/csv']}
        maxBytes={KIND_RULES.spreadsheet.maxBytes}
        maxRows={CATALOG_LIMITS.maxImportRows}
      />
    </PageShell>
  );
}
