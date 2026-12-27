import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { ImportWizard } from '@/features/customers/components/import/import-wizard';
import { loadCustomerPermissions } from '@/features/customers/server/load';
import { customerRoutes } from '@/features/sales/common/routes';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.customers.import');
  return { title: t('title') };
}

/** CSV import with the module's validation preview before anything is written. */
export default async function ImportCustomersPage({
  params,
}: PageProps<'/app/[orgSlug]/customers/import'>) {
  const { orgSlug } = await params;
  const [permissions, t, tList] = await Promise.all([
    loadCustomerPermissions(orgSlug),
    getTranslations('dashboard.customers.import'),
    getTranslations('dashboard.customers.list'),
  ]);
  if (!permissions.manage) notFound();
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      breadcrumbs={[
        { label: tList('title'), href: customerRoutes.customers(orgSlug) },
        { label: t('title') },
      ]}
    >
      <ImportWizard orgSlug={orgSlug} />
    </PageShell>
  );
}
