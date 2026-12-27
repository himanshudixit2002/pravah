import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { env } from '@/env';
import { REMEMBER_DEVICE_COOKIE, authCookieOptions, remembersDevice } from './auth-cookies';

/**
 * Three server-side clients, each with a clear job (see README "Composition root"):
 *
 * - `createSupabaseServerClient()`: the signed-in user's session from cookies. Row Level Security
 *   applies, so it is the default for every use case that acts on behalf of a user.
 * - `getSupabaseServiceClient()`: the service role. Bypasses RLS; only for operations the modules
 *   declare worker-only (auth admin, platform-level writes). Never reaches the browser.
 * - `getSupabaseAnonClient()`: no session at all, for public reads inside `'use cache'` scopes,
 *   which cannot touch cookies.
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  const cookieStore = await cookies();
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        // Read at write time: the sign-in action sets the marker just before signing in.
        const rememberDevice = remembersDevice(cookieStore.get(REMEMBER_DEVICE_COOKIE)?.value);
        try {
          for (const cookie of cookiesToSet) {
            cookieStore.set(cookie.name, cookie.value, authCookieOptions(cookie, rememberDevice));
          }
        } catch {
          // Server Components cannot write cookies; `src/proxy.ts` already refreshed the session
          // for this request, and Server Actions and Route Handlers can write them.
        }
      },
    },
  });
}

const STATELESS_AUTH = {
  persistSession: false,
  autoRefreshToken: false,
  detectSessionInUrl: false,
} as const;

let serviceClient: SupabaseClient | undefined;
let anonClient: SupabaseClient | undefined;

export function getSupabaseServiceClient(): SupabaseClient {
  serviceClient ??= createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: STATELESS_AUTH,
  });
  return serviceClient;
}

export function getSupabaseAnonClient(): SupabaseClient {
  anonClient ??= createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: STATELESS_AUTH,
  });
  return anonClient;
}
