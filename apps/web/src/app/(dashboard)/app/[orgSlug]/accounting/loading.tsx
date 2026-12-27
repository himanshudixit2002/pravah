import { Skeleton } from '@pravah/ui-web/components/skeleton';
import { ViewSkeleton } from '@/features/accounting/components/view-skeleton';

/** Every accounting page while its first data streams in: header, section tabs, content. */
export default function AccountingLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="flex gap-2 overflow-hidden">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-9 w-24 shrink-0 rounded-full" />
        ))}
      </div>
      <ViewSkeleton cards={4} />
    </div>
  );
}
