import { type PlanDto } from '@pravah/billing-plans';
import { Skeleton, SkeletonText } from '@pravah/ui-web/components/skeleton';
import { getTranslations } from 'next-intl/server';
import { loadAdminScope } from '../server/scope';
import { BusinessDetail } from './business-detail';

/**
 * The drawer's content, streamed after the list (it sits inside `<Suspense>`): one business's detail
 * through `GetBusinessDetail`, which degrades without plan and usage when billing cannot answer.
 */
export async function BusinessDetailPanel({
  organizationId,
  plans,
}: {
  readonly organizationId: string;
  readonly plans: readonly PlanDto[];
}) {
  const [{ platformAdmin, ctx }, t] = await Promise.all([
    loadAdminScope(),
    getTranslations('admin.businesses.drawer'),
  ]);
  const detail = await platformAdmin.queries.getBusinessDetail.execute({ organizationId }, ctx);
  if (!detail.ok) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('loadFailed')}
      </p>
    );
  }
  return <BusinessDetail detail={detail.value} plans={plans} />;
}

export function BusinessDetailSkeleton() {
  return (
    <div className="grid gap-4" aria-busy="true">
      <div className="flex gap-2">
        <Skeleton className="h-6 w-20 rounded-full" />
        <Skeleton className="h-6 w-24 rounded-full" />
      </div>
      <div className="flex gap-2">
        <Skeleton className="h-8 w-28" />
        <Skeleton className="h-8 w-24" />
      </div>
      <SkeletonText lines={8} />
      <Skeleton className="h-24 w-full rounded-lg" />
    </div>
  );
}
