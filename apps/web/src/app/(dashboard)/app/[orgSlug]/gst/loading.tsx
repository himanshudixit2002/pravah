import { Skeleton } from '@pravah/ui-web/components/skeleton';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';

/** The GST page while the month's returns are built. */
export default function GstLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <ViewSkeleton cards={4} rows={10} />
    </div>
  );
}
