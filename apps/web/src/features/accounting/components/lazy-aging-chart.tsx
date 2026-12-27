'use client';

import { Skeleton } from '@pravah/ui-web/components/skeleton';
import dynamic from 'next/dynamic';

/**
 * The aging chart, loaded on the client after the page: recharts is heavy and the numbers are
 * already in the table beside it, so the first paint never waits for it.
 */
export const LazyAgingChart = dynamic(() => import('./aging-chart'), {
  ssr: false,
  loading: () => <Skeleton className="h-[220px] w-full rounded-lg" />,
});
