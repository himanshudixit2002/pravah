import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { RoleBuilderScreen } from '@/features/team/components/role-builder-screen';
import { loadRoleBuilder } from '@/features/team/server/load-roles';
import { dashboardBase } from '@/navigation/dashboard';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.company.roles.builder');
  return { title: t('newTitle') };
}

/** `/app/[orgSlug]/team/roles/new`: the custom role builder (`team.manage`). */
export default async function NewRolePage({ params }: PageProps<'/app/[orgSlug]/team/roles/new'>) {
  const { orgSlug } = await params;
  const [data, t, tRoles] = await Promise.all([
    loadRoleBuilder(orgSlug, null),
    getTranslations('dashboard.company.roles.builder'),
    getTranslations('dashboard.company.roles'),
  ]);
  if (!data) notFound();
  const rolesPath = `${dashboardBase(orgSlug)}/team/roles`;
  return (
    <PageShell
      title={t('newTitle')}
      description={t('newDescription')}
      breadcrumbs={[{ label: tRoles('title'), href: rolesPath }, { label: t('newTitle') }]}
    >
      <RoleBuilderScreen {...data} rolesPath={rolesPath} />
    </PageShell>
  );
}
