import 'server-only';
import { cacheLife } from 'next/cache';
import { env } from '@/env';
import { getPlatform } from '@/server/platform';
import {
  FALLBACK_AUTH_PROVIDERS,
  toAuthProviders,
  type AuthProviders,
} from '../lib/auth-providers';

/**
 * The auth server's public provider switches (`GET /auth/v1/settings`), shared by every visitor
 * for a few minutes. Decides whether the Google button and the phone tab are usable.
 */
export async function getAuthProviders(): Promise<AuthProviders> {
  'use cache';
  cacheLife('minutes');
  try {
    const response = await fetch(new URL('/auth/v1/settings', env.NEXT_PUBLIC_SUPABASE_URL), {
      headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY },
    });
    if (!response.ok) {
      getPlatform().logger.warn('auth settings unavailable', { status: response.status });
      return FALLBACK_AUTH_PROVIDERS;
    }
    return toAuthProviders(await response.json());
  } catch (error) {
    getPlatform().logger.warn('auth settings unreachable', { error });
    return FALLBACK_AUTH_PROVIDERS;
  }
}
