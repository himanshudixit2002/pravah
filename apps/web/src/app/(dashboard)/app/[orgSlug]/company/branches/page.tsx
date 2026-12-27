import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { BranchesView } from '@/features/company/branches/branches-view';
import { loadBranchesPage } from '@/features/company/server/load-company';
import { dashboardBase } from '@/navigation/dashboard';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.company.branches');
  return { title: t('title') };
}

/** `/app/[orgSlug]/company/branches`: every branch with address, map pin, contact and hours. */
export default async function BranchesPage({
  params,
}: PageProps<'/app/[orgSlug]/company/branches'>) {
  const { orgSlug } = await params;
  const [data, t, tProfile] = await Promise.all([
    loadBranchesPage(orgSlug),
    getTranslations('dashboard.company.branches'),
    getTranslations('dashboard.company.profile'),
  ]);
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      breadcrumbs={[
        { label: tProfile('pageTitle'), href: `${dashboardBase(orgSlug)}/company` },
        { label: t('title') },
      ]}
    >
      <BranchesView {...data} />
    </PageShell>
  );
}
