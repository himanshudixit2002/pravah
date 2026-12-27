import { Skeleton, SkeletonText } from '@pravah/ui-web/components/skeleton';

export default function PublicLoading() {
  return (
    <div
      className="mx-auto flex w-full max-w-screen-xl flex-col gap-8 px-4 py-12 sm:px-6"
      aria-busy="true"
    >
      <div className="space-y-3">
        <Skeleton className="h-10 w-2/3 max-w-xl" />
        <SkeletonText lines={2} className="max-w-2xl" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((card) => (
          <Skeleton key={card} className="aspect-[4/3] rounded-xl" />
        ))}
      </div>
    </div>
  );
}
