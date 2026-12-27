import { Button } from '@pravah/ui-web';
import { ShieldCheck } from 'lucide-react';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { InviteMemberDialog } from '@/features/team/components/invite-member-dialog';
import { TeamView } from '@/features/team/components/team-view';
import { loadTeamPage } from '@/features/team/server/load-team';
import { dashboardBase } from '@/navigation/dashboard';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.company.team');
  return { title: t('title') };
}

/** `/app/[orgSlug]/team`: members, roles and invitations (`team.view`; actions need `team.manage`). */
export default async function TeamPage({ params }: PageProps<'/app/[orgSlug]/team'>) {
  const { orgSlug } = await params;
  const [{ defaultRoleId, ...data }, t] = await Promise.all([
    loadTeamPage(orgSlug),
    getTranslations('dashboard.company.team'),
  ]);
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      actions={
        <>
          <Button asChild variant="outline" leadingIcon={<ShieldCheck />}>
            <Link href={`${dashboardBase(orgSlug)}/team/roles` as Route}>{t('rolesLink')}</Link>
          </Button>
          {data.canManage ? (
            <InviteMemberDialog
              orgSlug={orgSlug}
              roles={data.roleOptions}
              {...(defaultRoleId ? { defaultRoleId } : {})}
              branches={data.branches}
            />
          ) : null}
        </>
      }
    >
      <TeamView {...data} />
    </PageShell>
  );
}
