import { Skeleton, SkeletonText } from '@pravah/ui-web/components/skeleton';

/** Placeholder while a step's code loads. */
export function StepSkeleton() {
  return (
    <div className="grid gap-5" aria-busy="true">
      <SkeletonText lines={2} />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-40 justify-self-end" />
    </div>
  );
}
