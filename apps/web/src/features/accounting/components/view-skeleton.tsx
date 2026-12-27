import { Skeleton, SkeletonText } from '@pravah/ui-web/components/skeleton';

/**
 * The shimmer a finance view shows while its data streams in, shaped like the view: optional KPI
 * cards, then a panel of rows. The page header and the section navigation render immediately.
 */
export function ViewSkeleton({
  cards = 0,
  rows = 8,
}: {
  readonly cards?: number;
  readonly rows?: number;
}) {
  return (
    <div className="grid gap-6" aria-busy="true">
      {cards > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: cards }, (_, index) => (
            <Skeleton key={index} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : null}
      <div className="grid gap-3 rounded-xl border border-border p-4">
        <Skeleton className="h-5 w-48" />
        <SkeletonText lines={rows} />
      </div>
    </div>
  );
}
