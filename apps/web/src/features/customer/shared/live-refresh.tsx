'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export interface LiveRefreshProps {
  /** A table in the Realtime publication; RLS limits the events to the customer's own rows. */
  readonly table: string;
  /** A Realtime filter such as `id=eq.<uuid>`. */
  readonly filter: string;
  /** Collapses bursts (one transition writes several rows) into one refresh. */
  readonly debounceMs?: number;
}

/**
 * Re-renders the current server page whenever the watched row changes (Supabase Realtime), so a
 * status moves on screen the moment the business acts: no polling and no client copy of the data.
 */
export function LiveRefresh({ table, filter, debounceMs = 400 }: LiveRefreshProps) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    const channel = client
      .channel(`account:${table}:${filter}`)
      .on('postgres_changes', { event: '*', schema: 'public', table, filter }, () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => router.refresh(), debounceMs);
      })
      .subscribe();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      void client.removeChannel(channel);
    };
  }, [table, filter, debounceMs, router]);

  return null;
}
