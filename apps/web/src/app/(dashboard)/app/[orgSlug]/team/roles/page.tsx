import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { RolesOverview } from '@/features/team/components/roles-overview';
import { loadRolesPage } from '@/features/team/server/load-roles';
import { dashboardBase } from '@/navigation/dashboard';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.company.roles');
  return { title: t('title') };
}

/** `/app/[orgSlug]/team/roles`: built-in roles explained and the business's custom roles. */
export default async function RolesPage({ params }: PageProps<'/app/[orgSlug]/team/roles'>) {
  const { orgSlug } = await params;
  const [data, t, tTeam] = await Promise.all([
    loadRolesPage(orgSlug),
    getTranslations('dashboard.company.roles'),
    getTranslations('dashboard.company.team'),
  ]);
  const teamPath = `${dashboardBase(orgSlug)}/team`;
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      breadcrumbs={[{ label: tTeam('title'), href: teamPath }, { label: t('title') }]}
    >
      <RolesOverview {...data} basePath={`${teamPath}/roles`} />
    </PageShell>
  );
}
