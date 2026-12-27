import { Skeleton, SkeletonText } from '@pravah/ui-web/components/skeleton';

export default function AccountLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((card) => (
          <Skeleton key={card} className="h-24 rounded-xl" />
        ))}
      </div>
      <SkeletonText lines={5} />
    </div>
  );
}
