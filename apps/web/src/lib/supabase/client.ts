'use client';

import { createBrowserClient } from '@supabase/ssr';
import { type SupabaseClient } from '@supabase/supabase-js';
import { env } from '@/env';

/**
 * The browser client (Realtime subscriptions, direct Storage uploads to signed URLs). It shares the
 * cookie session the server writes; `@supabase/ssr` keeps one instance per page.
 */
export function getSupabaseBrowserClient(): SupabaseClient {
  return createBrowserClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}
