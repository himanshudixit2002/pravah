import { Button } from '@pravah/ui-web/components/button';
import { CreditCard, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { loadPlans } from '@/features/admin/plans/load-plans';
import { PlanCards } from '@/features/admin/plans/plan-cards';
import { adminPaths } from '@/features/admin/shared/paths';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.admin.items');
  return { title: t('plans') };
}

/** `/admin/plans`: every plan (hidden ones too) with prices, limits and features; edit or add one. */
export default async function AdminPlansPage() {
  const [plans, t, tNav] = await Promise.all([
    loadPlans(),
    getTranslations('admin.plans'),
    getTranslations('nav.admin.items'),
  ]);
  const newPlan = (
    <Button asChild leadingIcon={<Plus />}>
      <Link href={adminPaths.newPlan()}>{t('newPlan')}</Link>
    </Button>
  );
  return (
    <PageShell title={tNav('plans')} description={t('description')} actions={newPlan}>
      {plans.length === 0 ? (
        <EmptyPageState
          icon={<CreditCard />}
          title={t('emptyTitle')}
          description={t('emptyDescription')}
          action={newPlan}
        />
      ) : (
        <PlanCards plans={plans} />
      )}
    </PageShell>
  );
}
