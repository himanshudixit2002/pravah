import { Skeleton, SkeletonText } from '@pravah/ui-web/components/skeleton';

/** Auth screens are quick; the skeleton mirrors the card so nothing jumps when it arrives. */
export default function AuthLoading() {
  return (
    <div className="mx-auto w-full max-w-md" aria-busy="true">
      <div className="grid gap-5 rounded-xl border border-border bg-card p-6 shadow-xs">
        <div className="grid gap-2">
          <Skeleton className="h-8 w-40" />
          <SkeletonText lines={1} />
        </div>
        <Skeleton className="h-10 w-full" />
        <div className="grid gap-3">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-10 w-full" />
        </div>
        <Skeleton className="h-10 w-full" />
      </div>
    </div>
  );
}
