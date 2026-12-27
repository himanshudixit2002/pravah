'use client';

import { Skeleton } from '@pravah/ui-web/components/skeleton';
import dynamic from 'next/dynamic';

/**
 * The overview charts, loaded on the client after the page: recharts is heavy and the headline
 * numbers are already on screen, so the first paint never waits for it.
 */
export const LazyAnalyticsCharts = dynamic(() => import('./analytics-charts'), {
  ssr: false,
  loading: () => (
    <div className="grid gap-4 xl:grid-cols-2" aria-hidden="true">
      <Skeleton className="h-[340px] rounded-xl xl:col-span-2" />
      <Skeleton className="h-[320px] rounded-xl" />
      <Skeleton className="h-[320px] rounded-xl" />
    </div>
  ),
});
