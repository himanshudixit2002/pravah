import { Skeleton, SkeletonText } from '@pravah/ui-web/components/skeleton';

/** Shown while a dashboard page streams in: the header and a card grid, in the page's layout. */
export default function DashboardLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((card) => (
          <Skeleton key={card} className="h-28 rounded-xl" />
        ))}
      </div>
      <div className="space-y-3 rounded-xl border border-border p-4">
        <SkeletonText lines={6} />
      </div>
    </div>
  );
}
