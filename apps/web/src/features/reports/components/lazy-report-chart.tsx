'use client';

import { Skeleton } from '@pravah/ui-web/components/skeleton';
import dynamic from 'next/dynamic';

/** Report charts load after the table, on the client only (recharts stays out of first load). */
export const LazyReportChart = dynamic(() => import('./report-chart'), {
  ssr: false,
  loading: () => <Skeleton className="h-[260px] w-full rounded-lg" />,
});
