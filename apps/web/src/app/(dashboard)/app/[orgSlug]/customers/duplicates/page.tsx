import { CheckCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { DuplicatesView } from '@/features/customers/components/duplicates/duplicates-view';
import { loadDuplicatesPage } from '@/features/customers/server/load';
import { customerRoutes } from '@/features/sales/common/routes';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.customers.duplicates');
  return { title: t('title') };
}

/** Duplicate finder (similar names; contacts are unique already) and the merge wizard. */
export default async function DuplicatesPage({
  params,
}: PageProps<'/app/[orgSlug]/customers/duplicates'>) {
  const { orgSlug } = await params;
  const [data, t, tList] = await Promise.all([
    loadDuplicatesPage(orgSlug),
    getTranslations('dashboard.customers.duplicates'),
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
      {data.groups.length === 0 ? (
        <EmptyPageState
          icon={<CheckCheck />}
          title={t('empty.title')}
          description={t('empty.description')}
        />
      ) : (
        <DuplicatesView
          orgSlug={orgSlug}
          groups={data.groups}
          canManage={data.permissions.manage}
          timeZone={data.timeZone}
        />
      )}
    </PageShell>
  );
}
