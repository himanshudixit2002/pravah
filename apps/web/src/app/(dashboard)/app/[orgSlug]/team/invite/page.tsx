import { Card, CardContent } from '@pravah/ui-web';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { InviteMemberScreen } from '@/features/team/components/invite-member-screen';
import { loadTeamPage } from '@/features/team/server/load-team';
import { dashboardBase } from '@/navigation/dashboard';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.company.team.invite');
  return { title: t('title') };
}

/** `/app/[orgSlug]/team/invite`: the invitation form on its own page (`team.manage`). */
export default async function InviteMemberPage({
  params,
}: PageProps<'/app/[orgSlug]/team/invite'>) {
  const { orgSlug } = await params;
  const [data, t, tTeam] = await Promise.all([
    loadTeamPage(orgSlug),
    getTranslations('dashboard.company.team.invite'),
    getTranslations('dashboard.company.team'),
  ]);
  if (!data.canManage) notFound();
  const teamPath = `${dashboardBase(orgSlug)}/team`;
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      breadcrumbs={[{ label: tTeam('title'), href: teamPath }, { label: t('title') }]}
    >
      <Card className="max-w-xl">
        <CardContent className="pt-6">
          <InviteMemberScreen
            orgSlug={orgSlug}
            teamPath={teamPath}
            roles={data.roleOptions}
            {...(data.defaultRoleId ? { defaultRoleId: data.defaultRoleId } : {})}
            branches={data.branches}
          />
        </CardContent>
      </Card>
    </PageShell>
  );
}
