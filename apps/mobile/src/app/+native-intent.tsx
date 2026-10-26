import { getEnv } from '@/env';
import { createDeepLinkConfig, resolveIncomingPath } from '@/lib/deeplinks';

/**
 * Rewrites links that open the app (pravah:// URLs, universal links on the web origin, the web
 * app's public paths) to the routes that show them. Unknown links pass through unchanged, and a
 * failure never blocks the launch.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    return resolveIncomingPath(path, createDeepLinkConfig(getEnv().EXPO_PUBLIC_APP_URL));
  } catch {
    return path;
  }
}
