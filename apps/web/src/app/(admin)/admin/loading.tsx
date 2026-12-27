import { Skeleton, SkeletonText } from '@pravah/ui-web/components/skeleton';

export default function AreaLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <Skeleton className="h-8 w-56" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((card) => (
          <Skeleton key={card} className="h-28 rounded-xl" />
        ))}
      </div>
      <SkeletonText lines={6} />
    </div>
  );
}
