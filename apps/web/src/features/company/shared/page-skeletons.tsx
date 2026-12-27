import { Skeleton, SkeletonText } from '@pravah/ui-web';

/**
 * Loading states shaped like the pages they stand in for, so content does not jump when it
 * streams in: a header, then tabs and a form card, or filters and table rows.
 */
function HeaderSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-96 max-w-full" />
    </div>
  );
}

export function FormPageSkeleton({ tabs = 0 }: { readonly tabs?: number }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <HeaderSkeleton />
      {tabs > 0 ? (
        <div className="flex gap-4 overflow-hidden border-b border-border pb-2">
          {Array.from({ length: tabs }, (_, index) => (
            <Skeleton key={index} className="h-5 w-24 shrink-0" />
          ))}
        </div>
      ) : null}
      <div className="space-y-5 rounded-xl border border-border p-6">
        <Skeleton className="h-6 w-48" />
        <div className="grid gap-5 md:grid-cols-2">
          {[0, 1, 2, 3].map((field) => (
            <div key={field} className="space-y-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-10 w-full" />
            </div>
          ))}
        </div>
        <SkeletonText lines={2} />
      </div>
    </div>
  );
}

export function TablePageSkeleton({ rows = 8 }: { readonly rows?: number }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <HeaderSkeleton />
      <div className="flex flex-wrap gap-3">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-10 w-36" />
      </div>
      <div className="divide-y divide-border rounded-xl border border-border">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex items-center gap-4 p-4">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="hidden h-4 w-24 sm:block" />
            <Skeleton className="hidden h-4 w-20 md:block" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function CardsPageSkeleton({ cards = 3 }: { readonly cards?: number }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <HeaderSkeleton />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: cards }, (_, index) => (
          <Skeleton key={index} className="h-56 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
