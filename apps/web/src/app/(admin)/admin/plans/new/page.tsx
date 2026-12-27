import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { PlanEditor } from '@/features/admin/plans/plan-editor';
import { loadAdminScope } from '@/features/admin/server/scope';
import { adminPaths } from '@/features/admin/shared/paths';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin.plans.editor');
  return { title: t('titleNew') };
}

/** `/admin/plans/new`: a new plan (code, prices, trial, limits, features, visibility). */
export default async function AdminNewPlanPage() {
  const [, t, tNav] = await Promise.all([
    loadAdminScope(),
    getTranslations('admin.plans.editor'),
    getTranslations('nav.admin.items'),
  ]);
  return (
    <PageShell
      title={t('titleNew')}
      breadcrumbs={[{ label: tNav('plans'), href: adminPaths.plans() }, { label: t('titleNew') }]}
    >
      <PlanEditor plan={null} />
    </PageShell>
  );
}
