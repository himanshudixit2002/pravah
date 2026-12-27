import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { loadPlan } from '@/features/admin/plans/load-plans';
import { PlanEditor } from '@/features/admin/plans/plan-editor';
import { adminPaths } from '@/features/admin/shared/paths';

type PlanPageProps = PageProps<'/admin/plans/[code]'>;

export async function generateMetadata({ params }: PlanPageProps): Promise<Metadata> {
  const plan = await loadPlan((await params).code);
  return { title: plan.name };
}

/**
 * `/admin/plans/[code]`: edit a plan's prices, trial, limits, features and visibility, with the
 * changes listed before saving. Saved plans reach businesses without a deploy.
 */
export default async function AdminPlanPage({ params }: PlanPageProps) {
  const code = (await params).code;
  const [plan, t, tNav] = await Promise.all([
    loadPlan(code),
    getTranslations('admin.plans'),
    getTranslations('nav.admin.items'),
  ]);
  return (
    <PageShell
      title={t('edit', { plan: plan.name })}
      description={t('description')}
      breadcrumbs={[{ label: tNav('plans'), href: adminPaths.plans() }, { label: plan.name }]}
    >
      <PlanEditor key={`${plan.code}:${plan.version}`} plan={plan} />
    </PageShell>
  );
}
