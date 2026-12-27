'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode } from 'react';
import { getQueryClient } from '@/lib/query/query-client';

/**
 * TanStack Query for the signed-in areas (dashboard, account, accountant, admin), mounted by their
 * layouts so public pages do not ship it. A public page that needs it wraps its subtree in this.
 */
export function QueryProvider({ children }: { readonly children: ReactNode }) {
  return <QueryClientProvider client={getQueryClient()}>{children}</QueryClientProvider>;
}
