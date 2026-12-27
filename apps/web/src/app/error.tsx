'use client';

import { RouteError, type RouteErrorProps } from '@/components/states/route-error';

/** Catches what no nearer `error.tsx` handled (including errors thrown by section layouts). */
export default function RootError(props: RouteErrorProps) {
  return (
    <main id="main-content" className="flex min-h-dvh flex-col">
      <RouteError {...props} />
    </main>
  );
}
