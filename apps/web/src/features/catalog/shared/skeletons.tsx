import { Skeleton, SkeletonText } from '@pravah/ui-web/components/skeleton';

/** Header, toolbar and table rows: what a list page looks like while it streams in. */
export function ListPageSkeleton({ rows = 8 }: { readonly rows?: number }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="flex flex-wrap gap-3">
        <Skeleton className="h-10 w-full sm:w-72" />
        <Skeleton className="h-10 w-36" />
        <Skeleton className="h-10 w-36" />
      </div>
      <div className="flex flex-col gap-3 rounded-xl border border-border p-4">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex items-center gap-3">
            <Skeleton className="size-10 shrink-0 rounded-md" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="hidden h-4 w-24 sm:block" />
            <Skeleton className="hidden h-4 w-20 md:block" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Two-column form cards: the product editor and other editors while they load. */
export function FormPageSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-6">
          {[0, 1, 2].map((card) => (
            <div key={card} className="space-y-4 rounded-xl border border-border p-6">
              <Skeleton className="h-5 w-40" />
              <SkeletonText lines={4} />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-6">
          {[0, 1].map((card) => (
            <div key={card} className="space-y-4 rounded-xl border border-border p-6">
              <Skeleton className="h-5 w-32" />
              <SkeletonText lines={3} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
