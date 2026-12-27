import { Skeleton, SkeletonText } from '@pravah/ui-web/components/skeleton';

/**
 * Loading placeholders shaped like the screens they stand in for (shimmer, no spinners), used by
 * the account's `loading.tsx` files and Suspense boundaries.
 */

function PageHeaderSkeleton() {
  return (
    <div className="mb-6 grid gap-2">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-80 max-w-full" />
    </div>
  );
}

export function SettingsSkeleton({ withHeader = false }: { readonly withHeader?: boolean }) {
  return (
    <div aria-busy="true" className="grid gap-6">
      {withHeader ? <PageHeaderSkeleton /> : null}
      {[0, 1].map((card) => (
        <div key={card} className="grid gap-4 rounded-xl border border-border p-4 sm:p-6">
          <Skeleton className="h-6 w-40" />
          <SkeletonText lines={2} />
          <Skeleton className="h-10 w-full max-w-md" />
          <Skeleton className="h-10 w-full max-w-md" />
        </div>
      ))}
    </div>
  );
}

export function ListSkeleton({
  rows = 5,
  withHeader = false,
}: {
  readonly rows?: number;
  readonly withHeader?: boolean;
}) {
  return (
    <div aria-busy="true" className="grid gap-3">
      {withHeader ? <PageHeaderSkeleton /> : null}
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="flex items-center gap-3 rounded-lg border border-border p-4">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-2/3" />
          </div>
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function CardGridSkeleton({
  cards = 6,
  withHeader = false,
}: {
  readonly cards?: number;
  readonly withHeader?: boolean;
}) {
  return (
    <div aria-busy="true" className="grid gap-4">
      {withHeader ? <PageHeaderSkeleton /> : null}
      <Skeleton className="h-10 w-72 max-w-full rounded-lg" />
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: cards }, (_, card) => (
          <Skeleton key={card} className="aspect-[1.6/1] w-full rounded-2xl" />
        ))}
      </div>
    </div>
  );
}

export function DetailSkeleton({ withHeader = true }: { readonly withHeader?: boolean }) {
  return (
    <div aria-busy="true" className="grid gap-6">
      {withHeader ? <PageHeaderSkeleton /> : null}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid gap-4 rounded-xl border border-border p-4 sm:p-6">
          <Skeleton className="h-6 w-48" />
          <SkeletonText lines={6} />
        </div>
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function OverviewSkeleton() {
  return (
    <div aria-busy="true" className="grid gap-6">
      <PageHeaderSkeleton />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((card) => (
          <Skeleton key={card} className="h-28 rounded-xl" />
        ))}
      </div>
      <ListSkeleton rows={4} />
    </div>
  );
}
