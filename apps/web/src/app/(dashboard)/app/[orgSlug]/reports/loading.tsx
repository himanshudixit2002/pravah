import { Skeleton } from '@pravah/ui-web/components/skeleton';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';

/** Report pages while their data streams in. */
export default function ReportsLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <ViewSkeleton cards={3} rows={10} />
    </div>
  );
}
