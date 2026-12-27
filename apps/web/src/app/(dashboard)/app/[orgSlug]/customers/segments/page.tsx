import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { SegmentsManager } from '@/features/customers/components/segments/segments-manager';
import { loadSegmentsPage } from '@/features/customers/server/load';
import { customerRoutes } from '@/features/sales/common/routes';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.customers.segments');
  return { title: t('title') };
}

/** Rule-based segments: conditions UI → the customers module's segment DSL, with a live count. */
export default async function SegmentsPage({ params }: PageProps<'/app/[orgSlug]/customers/segments'>) {
  const { orgSlug } = await params;
  const [data, t, tList] = await Promise.all([
    loadSegmentsPage(orgSlug),
    getTranslations('dashboard.customers.segments'),
    getTranslations('dashboard.customers.list'),
  ]);
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      breadcrumbs={[
        { label: tList('title'), href: customerRoutes.customers(orgSlug) },
        { label: t('title') },
      ]}
    >
      <SegmentsManager
        orgSlug={orgSlug}
        segments={data.segments}
        canManage={data.permissions.manage}
      />
    </PageShell>
  );
}
