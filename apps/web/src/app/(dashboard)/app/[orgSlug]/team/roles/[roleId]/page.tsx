import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { PageShell } from '@/components/page-shell';
import { RoleBuilderScreen } from '@/features/team/components/role-builder-screen';
import { loadRoleBuilder } from '@/features/team/server/load-roles';
import { dashboardBase } from '@/navigation/dashboard';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.company.roles.builder');
  return { title: t('editTitle') };
}

/** `/app/[orgSlug]/team/roles/[roleId]`: edit a custom role; built-in roles 404. */
export default async function EditRolePage({
  params,
}: PageProps<'/app/[orgSlug]/team/roles/[roleId]'>) {
  const { orgSlug, roleId } = await params;
  if (!z.uuid().safeParse(roleId).success) notFound();
  const [data, t, tRoles] = await Promise.all([
    loadRoleBuilder(orgSlug, roleId),
    getTranslations('dashboard.company.roles.builder'),
    getTranslations('dashboard.company.roles'),
  ]);
  if (!data?.role) notFound();
  const rolesPath = `${dashboardBase(orgSlug)}/team/roles`;
  return (
    <PageShell
      title={t('editTitle')}
      description={data.role.name}
      breadcrumbs={[{ label: tRoles('title'), href: rolesPath }, { label: data.role.name }]}
    >
      <RoleBuilderScreen {...data} rolesPath={rolesPath} />
    </PageShell>
  );
}
