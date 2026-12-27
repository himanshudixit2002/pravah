import { Skeleton, SkeletonText } from '@pravah/ui-web/components/skeleton';

/** Mirrors the wizard: heading, the progress checklist and the step card. */
export default function OnboardingLoading() {
  return (
    <div className="@container mx-auto grid w-full max-w-6xl grid-cols-1 gap-6" aria-busy="true">
      <div className="grid gap-2">
        <Skeleton className="h-9 w-64" />
        <SkeletonText lines={1} className="max-w-xl" />
      </div>
      <div className="grid grid-cols-1 gap-6 @3xl:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="grid content-start gap-3">
          <Skeleton className="h-2 w-full" />
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <Skeleton key={row} className="h-7 w-full" />
          ))}
        </div>
        <div className="grid gap-5 rounded-xl border border-border bg-card p-6">
          <Skeleton className="h-6 w-48" />
          <SkeletonText lines={2} />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-10 w-40 justify-self-end" />
        </div>
      </div>
    </div>
  );
}
